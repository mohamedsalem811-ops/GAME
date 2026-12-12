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

describeDb('live tracking: the recipient link, the seller view, the SMS and the rating (e2e)', () => {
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


  const track = (token: string) => http().get(`/api/public/track/${token}`);
  const smsTo = async (phone: string) => (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e)).filter((e: { phone: string }) => e.phone === phone);

  it('follows the order from the link, shows the driver only while the parcel is on its way, and texts the link once', async () => {
    jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#808080' } }).jpeg().toBuffer();
    await driver('A', '0930000201', 'motorbike', north(site('Dahra'), 600));
    await pool.query(`update users set name = 'Ali Salem' where id = $1`, [d.A.id]);
    const order = await newOrder();
    const token = (await sellerOrder(order.id)).trackToken as string;
    expect(token).toMatch(/^[A-Za-z0-9_-]{16}$/);
    await track('nope-nope-nope').expect(404);

    let t = (await track(token).expect(200)).body;
    expect(t.stage).toBe('finding_driver');
    expect(t.driver).toBeNull();
    expect(t.recipientFirstName).toBe('Sara');
    expect(t.toPay).toBeGreaterThan(lyd(100));
    // The recipient never sees the seller's or recipient's phone, or the driver's before the job.
    expect(JSON.stringify(t)).not.toContain('0925551234');

    await dispatch.tick();
    const offer = (await work('A')).offer;
    await http().post(`/api/driver/offers/${offer.id}/accept`).set('Authorization', d.A.auth).expect(200);
    t = (await track(token).expect(200)).body;
    expect(t.stage).toBe('to_pickup');
    expect(t.driver).toMatchObject({ firstName: 'Ali', vehicleType: 'motorbike', phone: '+218930000201' });
    // Before pickup the recipient sees no position; the seller does, with the distance to the shop.
    expect(t.driverAt).toBeNull();
    const live = (await http().get(`/api/seller/orders/${order.id}/live`).set('Authorization', seller).expect(200)).body;
    expect(live.stage).toBe('to_pickup');
    expect(live.driverAt).toBeTruthy();
    expect(live.metersLeft).toBeGreaterThan(400);
    expect(live.metersLeft).toBeLessThan(800);
    expect(live.etaMinutes).toBeGreaterThanOrEqual(1);
    // Another seller can't see it.
    const other = (await login('0921111112', 'seller')).auth;
    await http().get(`/api/seller/orders/${order.id}/live`).set('Authorization', other).expect(404);

    expect(await smsTo('+218925551234')).toHaveLength(0);
    await step('A', 'picked-up', { photoIds: [await photo('A', 'pickup')] }).expect(200);
    const sms = await smsTo('+218925551234');
    expect(sms).toHaveLength(1);
    expect(sms[0].message).toContain(`/t/${token}`);

    // Halfway there: the line moves and the estimate counts down.
    const ben = site('Ben Ashour');
    const dahra = site('Dahra');
    await http().post('/api/driver/location').set('Authorization', d.A.auth).send({ lat: (ben.lat + dahra.lat) / 2, lng: (ben.lng + dahra.lng) / 2 }).expect(204);
    t = (await track(token).expect(200)).body;
    expect(t.stage).toBe('on_the_way');
    expect(t.driverAt).toBeTruthy();
    expect(t.progress).toBeGreaterThan(0.3);
    expect(t.progress).toBeLessThan(0.7);
    expect(t.etaMinutes).toBeGreaterThanOrEqual(1);

    await step('A', 'arrived').expect(200);
    expect((await track(token).expect(200)).body.stage).toBe('arrived');
    // Arriving twice doesn't text again.
    expect(await smsTo('+218925551234')).toHaveLength(1);

    // Can't rate before delivery.
    expect((await http().post(`/api/public/track/${token}/rating`).send({ stars: 5 }).expect(409)).body.error).toBe('cannot_rate');
    await step('A', 'delivered', { photoIds: [], cashConfirmed: true }).expect(200);
    t = (await track(token).expect(200)).body;
    expect(t.stage).toBe('delivered');
    expect(t.driverAt).toBeNull();
    expect(t.driver.phone).toBeNull();
    expect(t.canRate).toBe(true);
    expect(t.steps.map((s: { stage: string }) => s.stage)).toEqual(['finding_driver', 'to_pickup', 'on_the_way', 'arrived', 'delivered']);

    await http().post(`/api/public/track/${token}/rating`).send({ stars: 6 }).expect(400);
    const rated = (await http().post(`/api/public/track/${token}/rating`).send({ stars: 4, comment: ' سريع ' }).expect(200)).body;
    expect(rated.rating).toEqual({ stars: 4, comment: 'سريع' });
    expect(rated.canRate).toBe(false);
    // Once only.
    await http().post(`/api/public/track/${token}/rating`).send({ stars: 1 }).expect(409);
  });

  it('sends no tracking SMS when the super admin turns it off', async () => {
    const settings = (await http().get('/api/admin/settings/dispatch').set('Authorization', admin).expect(200)).body;
    expect(settings.trackingSms).toBe(true);
    await http().put('/api/admin/settings/dispatch').set('Authorization', admin).send({ ...settings, trackingSms: false }).expect(200);
    const before = (await smsTo('+218925551234')).length;
    const order = await newOrder();
    await dispatch.tick();
    const offer = (await work('A')).offer;
    expect(offer?.orderId).toBe(order.id);
    await http().post(`/api/driver/offers/${offer.id}/accept`).set('Authorization', d.A.auth).expect(200);
    await step('A', 'picked-up', { photoIds: [await photo('A', 'pickup')] }).expect(200);
    expect(await smsTo('+218925551234')).toHaveLength(before);
  });
});
