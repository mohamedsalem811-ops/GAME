import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_DISPATCH_SETTINGS, lyd } from '@wasly/shared';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DEV_SMS_LOG_KEY } from '../src/sms/sms-sender';
import { TRIPOLI_SITES } from '../src/pricing/tripoli-draft';
import { DispatchService } from '../src/dispatch/dispatch.service';
import sharp from 'sharp';
import { SellerSummaryService } from '../src/orders/seller-summary.service';
import { tripoliToday } from '../src/common/tripoli-day';
import { PushService } from '../src/push/push.service';
import { DEV_PUSH_LOG_KEY } from '../src/push/push-sender';
import { signCurrentContract } from './contract-helper';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const site = (nameEn: string) => {
  const s = TRIPOLI_SITES.find((x) => x.nameEn === nameEn)!;
  return { lat: s.lat, lng: s.lng };
};
/** About `m` metres north of a place. */
const north = (p: { lat: number; lng: number }, m: number) => ({ lat: p.lat + m / 111_000, lng: p.lng });

describeDb('delivery steps: pickup, delivery, failure, return and release (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  let dispatch: DispatchService;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  let admin: string;
  let seller: string;
  const d: Record<string, { auth: string; id: string }> = {};

  async function login(phone: string, appName: string) {
    const e164 = `+218${phone.slice(1)}`;
    await kv.del(`otp:cooldown:${e164}`);
    await http().post('/api/auth/otp/request').send({ phone, app: appName }).expect(200);
    const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
    const code = entries.reverse().find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
    const res = await http().post('/api/auth/otp/verify').send({ phone, app: appName, code }).expect(200);
    // Sellers accept the terms before ordering; every test seller has.
    if (appName === 'seller' && res.status === 200) await http().post('/api/me/terms').set('Authorization', `Bearer ${res.body.accessToken}`).send({ version: 1 }).expect(200);
    return { auth: `Bearer ${res.body.accessToken}`, id: res.body.user.id as string };
  }

  /** A registered driver, online at a place. */
  async function driver(key: string, phone: string, vehicle: string, at: { lat: number; lng: number }) {
    d[key] = await login(phone, 'driver');
    await pool.query(`update users set status = 'active', name = $2 where id = $1`, [d[key].id, key]);
    await signCurrentContract(pool, d[key].id);
    await pool.query(`update driver_profiles set vehicle_type = $2 where user_id = $1`, [d[key].id, vehicle]);
    await http().put('/api/driver/online').set('Authorization', d[key].auth).send({ online: true }).expect(200);
    await http().post('/api/driver/location').set('Authorization', d[key].auth).send({ ...at, accuracy: 8 }).expect(204);
  }

  const work = async (key: string) => (await http().get('/api/driver/work').set('Authorization', d[key].auth).expect(200)).body;

  async function newOrder(vehicle = 'motorbike', goods = lyd(100)) {
    const [address] = (await http().get('/api/seller/addresses').set('Authorization', seller)).body;
    const res = await http()
      .post('/api/seller/orders')
      .set('Authorization', seller)
      .send({
        pickup: { addressId: address.id },
        drop: { point: site('Ben Ashour') },
        parcel: { size: vehicle === 'car' ? 'suitcase' : 'shoebox' },
        vehicle,
        paymentMethod: 'cash',
        feePayer: 'recipient',
        goodsAmount: goods,
        recipient: { name: 'Sara', phone: '0925551234' },
      });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as { id: string; code: string; deliveryCode: string | null };
  }

  /** Offers this order went to, by driver name. */
  async function offeredTo(orderId: string, status?: string) {
    const { rows } = await pool.query(
      `select u.name from order_offers f join users u on u.id = f.driver_id where f.order_id = $1 ${status ? 'and f.status = $2' : ''} order by f.distance_meters`,
      status ? [orderId, status] : [orderId],
    );
    return rows.map((r) => r.name);
  }

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });
    await pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL,
      REDIS_URL: 'redis://unused:6379',
      JWT_ACCESS_SECRET: 'a'.repeat(32),
      JWT_REFRESH_SECRET: 'b'.repeat(32),
      SUPER_ADMIN_PHONE: '0910000000',
      FILES_DIR: filesDir,
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config, kv)] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    // These tests move drivers without reporting where they are; the stop-distance check has its own test.
    await pool.query(`insert into app_settings (key, value) values ('dispatch', '{"stopMaxMeters":0}')`);
    dispatch = app.get(DispatchService);
    admin = (await login('0910000000', 'admin')).auth;
    await http().post('/api/admin/zones/load-draft').set('Authorization', admin).expect(201);
    seller = (await login('0921111111', 'seller')).auth;
    await http().post('/api/seller/addresses').set('Authorization', seller).send({ label: 'Shop', ...site('Dahra') }).expect(201);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  let jpeg: Buffer;
  async function photo(key: string, kind: string) {
    const res = await http()
      .post('/api/photos')
      .set('Authorization', d[key].auth)
      .field('kind', kind)
      .attach('photo', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' })
      .expect(201);
    return res.body.id as string;
  }
  const step = (key: string, path: string, body: object = {}) =>
    http().post(`/api/driver/job/${path}`).set('Authorization', d[key].auth).send(body);
  const sellerOrder = async (id: string) => (await http().get(`/api/seller/orders/${id}`).set('Authorization', seller).expect(200)).body;

  /** A new order, offered to and accepted by this driver. */
  async function assigned(key: string, goods?: number) {
    const order = await newOrder('motorbike', goods);
    await dispatch.tick();
    const offer = (await work(key)).offer;
    expect(offer?.orderId).toBe(order.id);
    await http().post(`/api/driver/offers/${offer.id}/accept`).set('Authorization', d[key].auth).expect(200);
    return order;
  }

  it('takes a parcel from pickup to delivery, with fresh camera photos at each step', async () => {
    jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#808080' } }).jpeg().toBuffer();
    await driver('A', '0930000101', 'motorbike', north(site('Dahra'), 300));
    const order = await assigned('A');
    expect(order.deliveryCode).toBeNull();

    // Steps can't be skipped.
    expect((await step('A', 'delivered', { photoIds: [await photo('A', 'delivery')], cashConfirmed: true }).expect(409)).body.error).toBe('wrong_step');

    const arrived = (await step('A', 'arrived').expect(200)).body;
    expect(arrived.arrivedPickupAt).toBeTruthy();
    expect(arrived.status).toBe('assigned');

    // A photo is required, and an old one won't do.
    await step('A', 'picked-up', { photoIds: [] }).expect(400);
    const old = await photo('A', 'pickup');
    await pool.query(`update photos set created_at = now() - interval '1 hour' where id = $1`, [old]);
    expect((await step('A', 'picked-up', { photoIds: [old] }).expect(422)).body.error).toBe('invalid_photo');
    // Nor a photo of another kind.
    expect((await step('A', 'picked-up', { photoIds: [await photo('A', 'delivery')] }).expect(422)).body.error).toBe('invalid_photo');

    const picked = (await step('A', 'picked-up', { photoIds: [await photo('A', 'pickup')] }).expect(200)).body;
    expect(picked.status).toBe('picked_up');
    expect(picked.photos.map((p: { kind: string }) => p.kind)).toContain('pickup');
    // Too late to give it back now.
    expect((await step('A', 'release', { reason: 'too_far' }).expect(409)).body.error).toBe('wrong_step');

    expect((await step('A', 'arrived').expect(200)).body.arrivedDropAt).toBeTruthy();
    // Cash on delivery: the driver confirms collecting it.
    const deliveryPhoto = await photo('A', 'delivery');
    expect((await step('A', 'delivered', { photoIds: [deliveryPhoto] }).expect(422)).body.error).toBe('cash_not_confirmed');
    const done = (await step('A', 'delivered', { photoIds: [deliveryPhoto], cashConfirmed: true }).expect(200)).body;
    expect(done.status).toBe('delivered');
    expect(done.cashCollected).toBeGreaterThan(lyd(100));

    expect((await work('A')).job).toBeNull();
    const seen = await sellerOrder(order.id);
    expect(seen.status).toBe('delivered');
    expect(seen.deliveredAt).toBeTruthy();
    expect(seen.cashCollected).toBe(done.cashCollected);
    expect(seen.events.map((e: { type: string }) => e.type)).toEqual(['created', 'assigned', 'arrived_pickup', 'picked_up', 'arrived_drop', 'delivered']);
    expect(seen.events[1].by).toBe('A');
    expect(seen.photos.map((p: { kind: string }) => p.kind).sort()).toEqual(['delivery', 'pickup']);

    // The seller rates the driver, once.
    expect(seen.canRateDriver).toBe(true);
    const rate = (body: object) => http().post(`/api/seller/orders/${order.id}/rate-driver`).set('Authorization', seller).send(body);
    expect((await rate({ stars: 6 }).expect(400)).body.error).toBe('invalid_input');
    const rated = (await rate({ stars: 5, tags: ['on_time', 'polite'], comment: 'Fast' }).expect(200)).body;
    expect(rated.sellerRating).toEqual({ stars: 5, tags: ['on_time', 'polite'], comment: 'Fast' });
    expect(rated.canRateDriver).toBe(false);
    expect((await rate({ stars: 1 }).expect(409)).body.error).toBe('cannot_rate');
  });

  it('asks for the recipient code on valuable orders, and limits wrong guesses', async () => {
    const order = await assigned('A', lyd(500));
    expect(order.deliveryCode).toMatch(/^\d{4}$/);
    expect((await work('A')).job.needsCode).toBe(true);

    await step('A', 'picked-up', { photoIds: [await photo('A', 'pickup')] }).expect(200);
    const wrong = order.deliveryCode === '0000' ? '1111' : '0000';
    const photoId = await photo('A', 'delivery');
    expect((await step('A', 'delivered', { photoIds: [photoId], cashConfirmed: true }).expect(422)).body.error).toBe('wrong_code');
    expect((await step('A', 'delivered', { photoIds: [photoId], cashConfirmed: true, code: wrong }).expect(422)).body.error).toBe('wrong_code');
    // When the super admin requires it, a delivery photo is needed; by default it is optional.
    const settings = (await http().get('/api/admin/settings/dispatch').set('Authorization', admin).expect(200)).body;
    expect(settings.deliveryPhotoRequired).toBe(false);
    await http().put('/api/admin/settings/dispatch').set('Authorization', admin).send({ ...settings, deliveryPhotoRequired: true }).expect(200);
    expect((await work('A')).job.deliveryPhotoRequired).toBe(true);
    expect((await step('A', 'delivered', { cashConfirmed: true, code: order.deliveryCode }).expect(422)).body.error).toBe('invalid_photo');
    await http().put('/api/admin/settings/dispatch').set('Authorization', admin).send(settings).expect(200);
    const done = await step('A', 'delivered', { cashConfirmed: true, code: order.deliveryCode }).expect(200);
    expect((await sellerOrder(order.id)).photos.map((p: { kind: string }) => p.kind)).toEqual(['pickup']);
    expect(done.body.status).toBe('delivered');
    // Hidden once delivered.
    expect((await sellerOrder(order.id)).deliveryCode).toBeNull();

    // Five wrong codes lock the order until the office steps in.
    const next = await assigned('A', lyd(500));
    await step('A', 'picked-up', { photoIds: [await photo('A', 'pickup')] }).expect(200);
    const p2 = await photo('A', 'delivery');
    const bad = next.deliveryCode === '0000' ? '1111' : '0000';
    for (let i = 0; i < 5; i++) await step('A', 'delivered', { photoIds: [p2], cashConfirmed: true, code: bad }).expect(422);
    await step('A', 'delivered', { photoIds: [p2], cashConfirmed: true, code: next.deliveryCode }).expect(429);
    await pool.query(`update orders set status = 'delivered' where id = $1`, [next.id]); // the office settles it
  });

  it('unlocks a failed delivery only after waiting and calling, then the parcel goes back to the seller', async () => {
    const order = await assigned('A');
    await step('A', 'picked-up', { photoIds: [await photo('A', 'pickup')] }).expect(200);
    const attempt = await photo('A', 'attempt');

    // Not arrived yet.
    expect((await step('A', 'failed', { reason: 'no_answer', photoIds: [attempt] }).expect(409)).body.error).toBe('fail_locked');
    await step('A', 'arrived').expect(200);
    // Arrived, but no calls and no waiting.
    expect((await step('A', 'failed', { reason: 'no_answer', photoIds: [attempt] }).expect(409)).body.error).toBe('fail_locked');
    for (let i = 0; i < 3; i++) await step('A', 'call', { to: 'recipient' }).expect(204);
    await step('A', 'call', { to: 'seller' }).expect(204);
    let job = (await work('A')).job;
    expect(job.recipientCalls).toBe(3);
    expect(job.failRules).toEqual({ minCalls: 3, waitMinutes: 10 });
    // Calls made, but the wait isn't over.
    await step('A', 'failed', { reason: 'no_answer', photoIds: [attempt] }).expect(409);
    await pool.query(`update orders set arrived_drop_at = now() - interval '11 minutes' where id = $1`, [order.id]);
    await pool.query(`update order_events set at = now() - interval '5 minutes' where order_id = $1 and type = 'call'`, [order.id]);
    job = (await step('A', 'failed', { reason: 'no_answer', note: 'Phone off', photoIds: [attempt] }).expect(200)).body;
    expect(job.status).toBe('failed');

    // Still carrying the parcel: no new offers until it is back.
    await newOrder();
    await dispatch.tick();
    expect((await work('A')).offer).toBeNull();

    await step('A', 'returned', { photoIds: [await photo('A', 'pickup')] }).expect(422);
    expect((await step('A', 'returned', { photoIds: [await photo('A', 'return')] }).expect(200)).body.status).toBe('returned');
    const seen = await sellerOrder(order.id);
    expect(seen).toMatchObject({ status: 'returned', failReason: 'no_answer' });
    expect(seen.events.find((e: { type: string }) => e.type === 'failed').data).toEqual({ reason: 'no_answer', note: 'Phone off' });
    expect((await work('A')).job).toBeNull();
  });

  it('fails at once when the recipient refuses in person', async () => {
    // Clear the order left waiting by the last test, so the next one goes to A.
    await pool.query(`update orders set status = 'cancelled' where status = 'pending'`);
    await assigned('A');
    await step('A', 'picked-up', { photoIds: [await photo('A', 'pickup')] }).expect(200);
    await step('A', 'failed', { reason: 'refused', photoIds: [await photo('A', 'attempt')] }).expect(200);
    await step('A', 'returned', { photoIds: [await photo('A', 'return')] }).expect(200);

    // Next time anyone sends to this number, the seller is warned; only counts, never who.
    const check = (await http().get('/api/seller/recipient-check?phone=0925551234').set('Authorization', seller).expect(200)).body;
    expect(check).toMatchObject({ refused: 1, warn: true });
    const clean = (await http().get('/api/seller/recipient-check?phone=0925559999').set('Authorization', seller).expect(200)).body;
    expect(clean).toEqual({ refused: 0, failed: 0, delivered: 0, warn: false });
  });

  it('lets a driver give an order back before pickup: it goes to another driver, and it is counted', async () => {
    await driver('B', '0930000102', 'motorbike', north(site('Dahra'), 600));
    const order = await assigned('A');
    await step('A', 'arrived').expect(200);
    await step('A', 'release', { reason: 'vehicle_problem' }).expect(204);
    expect((await work('A')).job).toBeNull();
    const back = await sellerOrder(order.id);
    expect(back).toMatchObject({ status: 'pending', driver: null, arrivedPickupAt: null });

    await dispatch.tick();
    expect((await work('A')).offer).toBeNull(); // never offered to the same driver again
    expect((await work('B')).offer?.orderId).toBe(order.id);

    const detail = (await http().get(`/api/admin/drivers/${d.A.id}`).set('Authorization', admin).expect(200)).body;
    expect(detail.releases).toBe(1);
    expect(detail.delivered).toBe(3);
    expect((await sellerOrder(order.id)).events.map((e: { type: string }) => e.type)).toContain('released');
  });

  it('sends push notifications: offers to drivers, news to the seller, cancellation to the driver', async () => {
    const push = app.get(PushService);
    const register = (auth: string, token: string, appName: string, lang = 'ar') =>
      http().post('/api/push/token').set('Authorization', auth).send({ token, app: appName, lang, platform: 'android' });
    await register(seller, 'not-a-token', 'seller').expect(400);
    await register(seller, 'ExponentPushToken[seller1]', 'seller', 'en').expect(204);
    await register(d.A.auth, 'ExponentPushToken[driverA]', 'driver').expect(204);
    // A phone that changes hands belongs to the last person who signed in.
    await register(d.B.auth, 'ExponentPushToken[shared]', 'driver').expect(204);
    await register(d.A.auth, 'ExponentPushToken[shared]', 'driver').expect(204);
    expect((await pool.query(`select user_id from push_tokens where token = 'ExponentPushToken[shared]'`)).rows[0].user_id).toBe(d.A.id);
    await http().post('/api/push/token/remove').set('Authorization', d.A.auth).send({ token: 'ExponentPushToken[shared]' }).expect(204);

    await kv.del(DEV_PUSH_LOG_KEY);
    await pool.query(`update orders set status = 'cancelled' where status = 'pending'`);
    const order = await assigned('A');
    await step('A', 'picked-up', { photoIds: [await photo('A', 'pickup')] }).expect(200);
    await step('A', 'delivered', { cashConfirmed: true }).expect(200);
    await push.idle();
    const log = (await kv.list(DEV_PUSH_LOG_KEY)).map((e) => JSON.parse(e)).reverse();
    const offer = log.find((m) => m.to === 'ExponentPushToken[driverA]');
    expect(offer).toMatchObject({ title: 'طلب جديد', channelId: 'offers', ttl: 30, data: { type: 'offer', orderId: order.id } });
    const toSeller = log.filter((m) => m.to === 'ExponentPushToken[seller1]');
    expect(toSeller.map((m) => m.title)).toEqual(['A driver is on the way', 'Picked up', 'Delivered']);
    expect(toSeller[0].body).toBe(`A accepted ${order.code}`);
    expect(toSeller[2].data).toEqual({ type: 'order', orderId: order.id });

    // The seller cancels after a driver accepted: the driver is told.
    await kv.del(DEV_PUSH_LOG_KEY);
    const second = await assigned('A');
    await http().post(`/api/seller/orders/${second.id}/cancel`).set('Authorization', seller).send({}).expect(200);
    await push.idle();
    const cancelled = (await kv.list(DEV_PUSH_LOG_KEY)).map((e) => JSON.parse(e)).find((m) => m.data.type === 'cancelled');
    expect(cancelled).toMatchObject({ to: 'ExponentPushToken[driverA]', title: 'أُلغي الطلب' });

    // A build with the chime: offers go to its own channel and ring with it; other news does not.
    await http().post('/api/push/token').set('Authorization', d.A.auth).send({ token: 'ExponentPushToken[driverA]', app: 'driver', platform: 'android', offerSound: true }).expect(204);
    await kv.del(DEV_PUSH_LOG_KEY);
    const third = await assigned('A');
    await http().post(`/api/seller/orders/${third.id}/cancel`).set('Authorization', seller).send({}).expect(200);
    await push.idle();
    const chimed = (await kv.list(DEV_PUSH_LOG_KEY)).map((e) => JSON.parse(e)).filter((m) => m.to === 'ExponentPushToken[driverA]');
    expect(chimed.find((m) => m.data.type === 'offer')).toMatchObject({ channelId: 'offers_chime', sound: 'wasly_offer.wav' });
    expect(chimed.find((m) => m.data.type === 'cancelled')).toMatchObject({ channelId: 'orders' });
    expect(chimed.find((m) => m.data.type === 'cancelled').sound).toBeUndefined();
  });
  it("sends each seller one evening summary of the day", async () => {
    const summaries = app.get(SellerSummaryService);
    const push = app.get(PushService);
    const today = tripoliToday();
    expect(await summaries.run(new Date(`${today}T15:00:00Z`))).toBe(0); // 17:00 in Tripoli: too early
    const day = await summaries.day(today);
    const sellerId = (await pool.query(`select id from users where phone = '+218921111111'`)).rows[0].id;
    const mine = day.find((x) => x.sellerId === sellerId);
    expect(mine?.delivered).toBeGreaterThan(0);
    await kv.del(DEV_PUSH_LOG_KEY);
    const evening = new Date(`${today}T20:00:00Z`); // 22:00
    expect(await summaries.run(evening)).toBe(day.length);
    expect(await summaries.run(evening)).toBe(0); // once a day
    await push.idle();
    const sent = (await kv.list(DEV_PUSH_LOG_KEY)).map((e) => JSON.parse(e)).find((m) => m.to === 'ExponentPushToken[seller1]');
    expect(sent).toMatchObject({ title: 'Your day with Wasly', data: { type: 'money' } });
    expect(sent.body).toContain(`${mine!.delivered} delivered`);
  });

  it('pays launch bonuses set by the super admin: on early deliveries and on reaching the day’s target', async () => {
    await pool.query(`update orders set status = 'cancelled' where status = 'pending'`);
    const done = (await pool.query(`select count(*)::int as n from orders where driver_id = $1 and status = 'delivered'`, [d.A.id])).rows[0].n as number;
    const today = (await pool.query(
      `select count(*)::int as n from orders where driver_id = $1 and status = 'delivered' and (delivered_at at time zone 'Africa/Tripoli')::date = (now() at time zone 'Africa/Tripoli')::date`,
      [d.A.id],
    )).rows[0].n as number;
    const rules = { enabled: true, endsOn: '', launch: { amount: 500, firstDeliveries: done + 1 }, daily: { deliveries: today + 2, amount: 3000 } };
    await http().put('/api/admin/settings/incentives').set('Authorization', d.A.auth).send(rules).expect(403);
    await http().put('/api/admin/settings/incentives').set('Authorization', admin).send({ ...rules, endsOn: 'soon' }).expect(400);
    await http().put('/api/admin/settings/incentives').set('Authorization', admin).send(rules).expect(200);
    expect((await work('A')).incentive).toMatchObject({ launch: { amount: 500, left: 1 }, daily: { target: today + 2, done: today, reached: false } });

    const deliver = async () => {
      await assigned('A');
      await step('A', 'picked-up', { photoIds: [await photo('A', 'pickup')] }).expect(200);
      return (await step('A', 'delivered', { cashConfirmed: true }).expect(200)).body;
    };
    expect((await deliver()).bonus).toBe(500); // the last launch-bonus delivery
    expect((await deliver()).bonus).toBe(3000); // reaches today's target
    expect((await deliver()).bonus).toBe(0);
    const view = (await work('A')).incentive;
    expect(view).toMatchObject({ launch: null, daily: { reached: true } });
    const lines = (await http().get('/api/driver/money').set('Authorization', d.A.auth).expect(200)).body.lines as { kind: string; amount: number }[];
    expect(lines.filter((l) => l.kind.endsWith('_bonus')).map((l) => l.kind).sort()).toEqual(['launch_bonus', 'target_bonus']);

    // Turned off, or past the end date: nothing more, and the screen shows nothing.
    await http().put('/api/admin/settings/incentives').set('Authorization', admin).send({ ...rules, endsOn: '2020-01-01' }).expect(200);
    expect((await work('A')).incentive).toBeNull();
    await http().put('/api/admin/settings/incentives').set('Authorization', admin).send({ ...rules, enabled: false }).expect(200);
  });

  it('pauses a driver who gives back too many orders, until the time is up or the office lifts it', async () => {
    const settings = (await http().get('/api/admin/settings/dispatch').set('Authorization', admin).expect(200)).body;
    // A gave one back earlier; two within the window pauses them.
    await http().put('/api/admin/settings/dispatch').set('Authorization', admin).send({ ...settings, releaseLimit: 2, releaseWindowDays: 7, releasePauseHours: 12 }).expect(200);
    await pool.query(`update orders set status = 'cancelled' where status in ('pending', 'assigned')`);
    await http().put('/api/driver/online').set('Authorization', d.A.auth).send({ online: true }).expect(200);

    // "Seller not ready" is not the driver's fault: never counted.
    await assigned('A');
    await step('A', 'release', { reason: 'seller_not_ready' }).expect(204);
    await pool.query(`update orders set status = 'cancelled' where status = 'pending'`);
    expect((await work('A')).pausedUntil).toBeNull();

    // Packaging that would not protect the parcel: needs a camera photo, which the shop sees; never counted.
    const badPack = await assigned('A');
    await step('A', 'release', { reason: 'bad_packaging' }).expect(400);
    await step('A', 'release', { reason: 'bad_packaging', photoIds: [await photo('A', 'pickup')] }).expect(204);
    expect((await sellerOrder(badPack.id)).photos.some((p: { kind: string }) => p.kind === 'pickup')).toBe(true);
    await pool.query(`update orders set status = 'cancelled' where status = 'pending'`);
    expect((await work('A')).pausedUntil).toBeNull();

    await assigned('A');
    await step('A', 'release', { reason: 'too_far' }).expect(204);
    await pool.query(`update orders set status = 'cancelled' where status = 'pending'`);
    const paused = await work('A');
    expect(paused.online).toBe(false);
    const hours = (new Date(paused.pausedUntil).getTime() - Date.now()) / 3_600_000;
    expect(hours).toBeGreaterThan(11.9);
    expect(hours).toBeLessThanOrEqual(12);
    const refused = await http().put('/api/driver/online').set('Authorization', d.A.auth).send({ online: true }).expect(403);
    expect(refused.body.error).toBe('driver_paused');
    expect((await http().get(`/api/admin/drivers/${d.A.id}`).set('Authorization', admin).expect(200)).body.pausedUntil).toBe(paused.pausedUntil);

    // The office lifts it; give-backs before the pause don't count again.
    await http().post(`/api/admin/drivers/${d.A.id}/unpause`).set('Authorization', seller).expect(403);
    expect((await http().post(`/api/admin/drivers/${d.A.id}/unpause`).set('Authorization', admin).expect(200)).body.pausedUntil).toBeNull();
    await http().put('/api/driver/online').set('Authorization', d.A.auth).send({ online: true }).expect(200);
    await assigned('A');
    await step('A', 'release', { reason: 'too_far' }).expect(204);
    expect((await work('A')).pausedUntil).toBeNull();
    await pool.query(`update orders set status = 'cancelled' where status = 'pending'`);
    await http().put('/api/admin/settings/dispatch').set('Authorization', admin).send(settings).expect(200);
  });
  it('takes steps saved on the phone with no signal: their own time and place only while the phone was out of reach', async () => {
    const settings = (await http().get('/api/admin/settings/dispatch').set('Authorization', admin).expect(200)).body;
    await pool.query(`update orders set status = 'cancelled' where status in ('pending', 'assigned')`);
    const order = await assigned('A');
    await pool.query(`update orders set assigned_at = now() - interval '2 hours' where id = $1`, [order.id]);
    const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
    // Forget the silence before this driver's first request in this file: they have been in touch since.
    await kv.del(`driver:gaps:${d.A.id}`);

    // The phone was in touch all along: a saved time from earlier counts as now.
    await step('A', 'arrived', { doneAt: ago(10) }).expect(200);
    const row = (await pool.query(`select arrived_pickup_at from orders where id = $1`, [order.id])).rows[0];
    expect(Date.now() - new Date(row.arrived_pickup_at).getTime()).toBeLessThan(60_000);
    const ev = (await pool.query(`select data from order_events where order_id = $1 and type = 'arrived_pickup'`, [order.id])).rows[0];
    expect(ev.data).toMatchObject({ savedOffline: true, offlineTime: 'server' });

    // And where the phone says it was is not taken on trust either: the server's last position counts.
    await http().put('/api/admin/settings/dispatch').set('Authorization', admin).send({ ...settings, stopMaxMeters: 200 }).expect(200);
    const o = await sellerOrder(order.id);

    // The phone goes quiet for an hour; the photo was uploaded before the signal dropped.
    const before = await photo('A', 'pickup');
    await pool.query(`update photos set created_at = now() - interval '50 minutes' where id = $1`, [before]);
    await kv.set(`driver:seen:${d.A.id}`, String(Date.now() - 60 * 60_000), 3600);
    // Inside the silence, the saved place is checked.
    const far = await step('A', 'picked-up', { photoIds: [before], where: { lat: o.pickup.lat + 0.05, lng: o.pickup.lng, accuracy: 10 }, doneAt: ago(45) }).expect(409);
    expect(far.body.error).toBe('too_far_from_stop');
    // Done 45 minutes ago with a photo from 50 minutes ago: sent late, still accepted, at its own time.
    await step('A', 'picked-up', { photoIds: [before], where: { lat: o.pickup.lat, lng: o.pickup.lng, accuracy: 10 }, doneAt: ago(45) }).expect(200);
    const picked = (await pool.query(`select picked_up_at from orders where id = $1`, [order.id])).rows[0];
    expect(Math.abs(new Date(picked.picked_up_at).getTime() - (Date.now() - 45 * 60_000))).toBeLessThan(60_000);
    const pev = (await pool.query(`select data from order_events where order_id = $1 and type = 'picked_up'`, [order.id])).rows[0];
    expect(pev.data.offlineTime).toBe('kept');

    await http().put('/api/admin/settings/dispatch').set('Authorization', admin).send(settings).expect(200);
    // A time in the future counts as now.
    await step('A', 'arrived', { doneAt: new Date(Date.now() + 3_600_000).toISOString() }).expect(200);
    const arr = (await pool.query(`select arrived_drop_at from orders where id = $1`, [order.id])).rows[0];
    expect(new Date(arr.arrived_drop_at).getTime()).toBeLessThanOrEqual(Date.now());

    // The office sees the steps sent later on the board.
    const board = (await http().get('/api/admin/tower').set('Authorization', admin).expect(200)).body;
    expect(board.orders.find((x: { id: string }) => x.id === order.id).sentLater).toBe(3);

    // A saved step refused on arrival is reported: an alert until something happens on the order.
    await step('A', 'refused-step', { orderId: order.id, step: 'delivered', code: 'wrong_code' }).expect(204);
    const alerted = (await http().get('/api/admin/tower').set('Authorization', admin).expect(200)).body;
    expect(alerted.alerts.find((a: { kind: string; orderId: string }) => a.kind === 'step_refused' && a.orderId === order.id)?.data).toEqual({ step: 'delivered', code: 'wrong_code' });
    // Not for an order the driver never had.
    const other = (await pool.query(`select o.id from orders o where o.driver_id is distinct from $1
      and not exists (select 1 from order_offers f where f.order_id = o.id and f.driver_id = $1)
      and not exists (select 1 from order_events e where e.order_id = o.id and e.actor_id = $1) limit 1`, [d.A.id])).rows[0];
    if (other) await step('A', 'refused-step', { orderId: other.id, step: 'delivered', code: 'x' }).expect(404);

    await step('A', 'delivered', { cashConfirmed: true }).expect(200);
    const after = (await http().get('/api/admin/tower').set('Authorization', admin).expect(200)).body;
    expect(after.alerts.some((a: { kind: string; orderId: string }) => a.kind === 'step_refused' && a.orderId === order.id)).toBe(false);
    const perf = (await http().get(`/api/admin/drivers/${d.A.id}/performance`).set('Authorization', admin).expect(200)).body;
    expect(perf.last30.sentLater).toBeGreaterThanOrEqual(1);
    expect(perf.last30.refusedSteps).toBeGreaterThanOrEqual(1);
  });
});
