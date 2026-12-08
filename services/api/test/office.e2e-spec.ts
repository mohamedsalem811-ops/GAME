import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { DEFAULT_DISPATCH_SETTINGS, lyd } from '@wasly/shared';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DEV_SMS_LOG_KEY } from '../src/sms/sms-sender';
import { TRIPOLI_SITES } from '../src/pricing/tripoli-draft';
import { DispatchService } from '../src/dispatch/dispatch.service';
import { FinanceService } from '../src/money/finance.service';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const site = (nameEn: string) => {
  const s = TRIPOLI_SITES.find((x) => x.nameEn === nameEn)!;
  return { lat: s.lat, lng: s.lng };
};
const north = (p: { lat: number; lng: number }, m: number) => ({ lat: p.lat + m / 111_000, lng: p.lng });

/** The fixes from the full check: office tools, payouts once, dispatch that never stalls, staff rules. */
describeDb('office tools and the audit fixes (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  let dispatch: DispatchService;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  let admin: { auth: string; id: string };
  let dispatcher: string;
  let support: string;
  let seller: { auth: string; id: string };
  const d: Record<string, { auth: string; id: string }> = {};
  let jpeg: Buffer;

  async function login(phone: string, appName: string) {
    const e164 = `+218${phone.slice(1)}`;
    await kv.del(`otp:cooldown:${e164}`);
    await http().post('/api/auth/otp/request').send({ phone, app: appName }).expect(200);
    const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
    const code = entries.find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
    const res = await http().post('/api/auth/otp/verify').send({ phone, app: appName, code }).expect(200);
    return { auth: `Bearer ${res.body.accessToken}`, id: res.body.user.id as string };
  }

  async function driver(key: string, phone: string, vehicle: string, at: { lat: number; lng: number }) {
    d[key] = await login(phone, 'driver');
    await pool.query(`update users set status = 'active', name = $2 where id = $1`, [d[key].id, key]);
    await pool.query(`update driver_profiles set vehicle_type = $2 where user_id = $1`, [d[key].id, vehicle]);
    await http().put('/api/driver/online').set('Authorization', d[key].auth).send({ online: true }).expect(200);
    await at_(key, at);
  }
  const at_ = (key: string, p: { lat: number; lng: number }) =>
    http().post('/api/driver/location').set('Authorization', d[key].auth).send({ ...p, accuracy: 8 }).expect(204);

  const work = async (key: string) => (await http().get('/api/driver/work').set('Authorization', d[key].auth).expect(200)).body;

  async function newOrder(opts: { goods?: number; pin?: boolean } = {}) {
    const [address] = (await http().get('/api/seller/addresses').set('Authorization', seller.auth)).body;
    const res = await http()
      .post('/api/seller/orders')
      .set('Authorization', seller.auth)
      .send({
        pickup: { addressId: address.id },
        drop: opts.pin === false ? { askRecipient: true } : { point: site('Ben Ashour') },
        parcel: { size: 'shoebox' },
        vehicle: 'motorbike',
        paymentMethod: 'cash',
        feePayer: 'recipient',
        goodsAmount: opts.goods ?? lyd(100),
        recipient: { name: 'Sara', phone: '0925551234' },
      });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as { id: string; code: string; deliveryCode: string | null; locationToken: string | null };
  }

  async function photo(key: string, kind: string) {
    const res = await http().post('/api/photos').set('Authorization', d[key].auth).field('kind', kind).attach('photo', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' }).expect(201);
    return res.body.id as string;
  }
  const step = (key: string, path: string, body: object = {}) => http().post(`/api/driver/job/${path}`).set('Authorization', d[key].auth).send(body);
  const office = (id: string, path: string, body: object = {}, auth = dispatcher) => http().post(`/api/admin/orders/${id}/${path}`).set('Authorization', auth).send(body);
  const order = async (id: string) => (await http().get(`/api/admin/orders/${id}`).set('Authorization', admin.auth).expect(200)).body;
  const books = () => app.get(FinanceService).checks();

  async function assigned(key: string, goods?: number) {
    const o = await newOrder({ goods });
    await dispatch.tick();
    const offer = (await work(key)).offer;
    expect(offer?.orderId).toBe(o.id);
    await http().post(`/api/driver/offers/${offer.id}/accept`).set('Authorization', d[key].auth).expect(200);
    return o;
  }
  async function pickedUp(key: string, goods?: number) {
    const o = await assigned(key, goods);
    await step(key, 'arrived').expect(200);
    await step(key, 'picked-up', { photoIds: [await photo(key, 'pickup')] }).expect(200);
    return o;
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
    dispatch = app.get(DispatchService);
    jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#808080' } }).jpeg().toBuffer();
    admin = await login('0910000000', 'admin');
    await http().post('/api/admin/zones/load-draft').set('Authorization', admin.auth).expect(201);
    await http().post('/api/admin/staff').set('Authorization', admin.auth).send({ phone: '0910000001', role: 'dispatcher', name: 'Disp' }).expect(201);
    await http().post('/api/admin/staff').set('Authorization', admin.auth).send({ phone: '0910000003', role: 'support', name: 'Sup' }).expect(201);
    dispatcher = (await login('0910000001', 'admin')).auth;
    support = (await login('0910000003', 'admin')).auth;
    seller = await login('0921111111', 'seller');
    await http().post('/api/seller/addresses').set('Authorization', seller.auth).send({ label: 'Shop', ...site('Dahra') }).expect(201);
    await driver('A', '0930000101', 'motorbike', north(site('Dahra'), 300));
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  it('lets the office cancel before pickup, with the fee only when asked', async () => {
    const o = await assigned('A');
    await office(o.id, 'cancel', { reason: 'x' }, support).expect(403);
    await office(o.id, 'cancel', { reason: 'Seller asked by phone', chargeFee: true }).expect(200);
    const after = await order(o.id);
    expect(after).toMatchObject({ status: 'cancelled', cancellationFee: lyd(3) });
    expect(after.events.at(-1)).toMatchObject({ type: 'cancelled', data: { by: 'office', reason: 'Seller asked by phone' } });
    expect((await work('A')).job).toBeNull();
    await office(o.id, 'cancel', { reason: 'again' }).expect(409);
    expect((await books()).ok).toBe(true);
  });

  it('sends a parcel back, records a return, and records a delivery the driver could not', async () => {
    const o = await pickedUp('A');
    await office(o.id, 'fail', { reason: 'Recipient travelled' }).expect(200);
    expect((await work('A')).job).toMatchObject({ status: 'failed' });
    await office(o.id, 'return', { reason: 'Seller has it' }).expect(200);
    expect(await order(o.id)).toMatchObject({ status: 'returned' });
    expect((await work('A')).job).toBeNull();

    const o2 = await pickedUp('A');
    await office(o2.id, 'deliver', { reason: 'Phone died at the door' }).expect(200);
    const done = await order(o2.id);
    expect(done).toMatchObject({ status: 'delivered', cashCollected: done.quote.driverCollects });
    expect((await books()).ok).toBe(true);
  });

  it('gives a new delivery code and lifts the lock after too many wrong codes', async () => {
    const o = await pickedUp('A', lyd(500));
    expect(o.deliveryCode).toMatch(/^\d{4}$/);
    const wrong = o.deliveryCode === '0000' ? '1111' : '0000';
    for (let i = 0; i < 5; i++) await step('A', 'delivered', { cashConfirmed: true, code: wrong }).expect(422);
    await step('A', 'delivered', { cashConfirmed: true, code: o.deliveryCode }).expect(429);
    await office(o.id, 'reset-code').expect(200);
    const fresh = (await http().get(`/api/seller/orders/${o.id}`).set('Authorization', seller.auth).expect(200)).body.deliveryCode;
    expect(fresh).toMatch(/^\d{4}$/);
    await step('A', 'delivered', { cashConfirmed: true, code: fresh }).expect(200);
    expect((await order(o.id)).events.map((e: { type: string }) => e.type)).toContain('code_reset');
  });

  it('fixes the recipient details; a new pin before a driver accepts also sets a new price', async () => {
    const o = await newOrder({ pin: false });
    await http().patch(`/api/admin/orders/${o.id}`).set('Authorization', dispatcher).send({ reason: 'nothing' }).expect(400);
    await http()
      .patch(`/api/admin/orders/${o.id}`)
      .set('Authorization', dispatcher)
      .send({ recipientPhone: '0926667777', landmark: 'Near the bakery', drop: site('Ben Ashour'), reason: 'Called the customer' })
      .expect(200);
    const after = await order(o.id);
    expect(after).toMatchObject({ status: 'pending', recipient: { phone: '+218926667777' }, drop: { landmark: 'Near the bakery' } });
    expect(after.quote.basePrice).toBeGreaterThan(0);
    expect(after.events.at(-1)).toMatchObject({ type: 'edited', data: { by: 'office' } });
    await office(o.id, 'cancel', { reason: 'test over' }).expect(200);
  });

  it('stops the recipient moving the pin once a driver has accepted', async () => {
    const o = await newOrder({ pin: false });
    await http().post(`/api/public/locate/${o.locationToken}`).send(site('Ben Ashour')).expect(200);
    await http().post(`/api/public/locate/${o.locationToken}`).send(north(site('Ben Ashour'), 200)).expect(200);
    await dispatch.tick();
    const offer = (await work('A')).offer;
    await http().post(`/api/driver/offers/${offer.id}/accept`).set('Authorization', d.A.auth).expect(200);
    const res = await http().post(`/api/public/locate/${o.locationToken}`).send(site('Gargaresh'));
    expect(res.status).toBe(409);
    expect(res.body.error).toBe('pin_locked');
    await office(o.id, 'cancel', { reason: 'test over' }).expect(200);
  });

  it('offers again after everyone passed, lets cars take motorbike orders, and expires pin waits', async () => {
    await http().put('/api/admin/settings/dispatch').set('Authorization', admin.auth).send({ ...DEFAULT_DISPATCH_SETTINGS, bikeOnlyMinutes: 1, reofferMinutes: 1 }).expect(200);
    await driver('C', '0930000102', 'car', north(site('Dahra'), 500));
    const o = await newOrder();
    await dispatch.tick();
    expect((await work('A')).offer?.orderId).toBe(o.id);
    expect((await work('C')).offer).toBeNull();
    await http().post(`/api/driver/offers/${(await work('A')).offer.id}/reject`).set('Authorization', d.A.auth).expect(204);
    // Two minutes on: the car driver gets it too.
    await pool.query(`update orders set dispatch_started_at = now() - interval '2 minutes' where id = $1`, [o.id]);
    await dispatch.tick();
    expect((await work('C')).offer?.orderId).toBe(o.id);
    await http().post(`/api/driver/offers/${(await work('C')).offer.id}/reject`).set('Authorization', d.C.auth).expect(204);
    // Everyone passed; after the pause the search starts again and A gets it once more.
    await pool.query(`update orders set dispatch_started_at = now() - interval '10 minutes' where id = $1`, [o.id]);
    await dispatch.tick();
    await dispatch.tick();
    expect((await work('A')).offer?.orderId).toBe(o.id);
    await office(o.id, 'cancel', { reason: 'test over' }).expect(200);

    const waiting = await newOrder({ pin: false });
    await pool.query(`update orders set created_at = now() - interval '25 hours' where id = $1`, [waiting.id]);
    await dispatch.tick();
    expect(await order(waiting.id)).toMatchObject({ status: 'cancelled', cancellationFee: 0, cancelReason: 'pin_expired' });
    await http().put('/api/driver/online').set('Authorization', d.C.auth).send({ online: false }).expect(200);
  });

  it('will not suspend a driver carrying a parcel; one not picked up yet goes back to the search', async () => {
    const o = await pickedUp('A');
    const res = await http().post(`/api/admin/drivers/${d.A.id}/suspend`).set('Authorization', admin.auth).send({ reason: 'test' });
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: 'driver_carrying', orderId: o.id });
    await office(o.id, 'deliver', { reason: 'done by phone' }).expect(200);

    const o2 = await assigned('A');
    await http().post(`/api/admin/drivers/${d.A.id}/suspend`).set('Authorization', admin.auth).send({ reason: 'test' }).expect(200);
    expect(await order(o2.id)).toMatchObject({ status: 'pending', driver: null });
    await office(o2.id, 'cancel', { reason: 'test over' }).expect(200);
    await pool.query(`update users set status = 'active' where id = $1`, [d.A.id]);
  });

  it('pays a seller once, even when the same payout is sent twice, and keeps the smallest payout', async () => {
    const pay = (body: object, auth = admin.auth) => http().post('/api/admin/money/payouts').set('Authorization', auth).send({ sellerId: seller.id, channel: 'cash', ...body });
    const m = (await http().get(`/api/admin/money/sellers/${seller.id}`).set('Authorization', admin.auth).expect(200)).body;
    expect(m.cash).toBeGreaterThan(0);
    await http().put('/api/admin/settings/finance').set('Authorization', admin.auth).send({ ...(await http().get('/api/admin/settings/finance').set('Authorization', admin.auth)).body, payoutMinimum: m.cash + lyd(1) }).expect(200);
    expect((await pay({ amount: lyd(1) }).expect(422)).body.error).toBe('below_payout_minimum');
    const requestId = randomUUID();
    await pay({ amount: lyd(1), requestId, belowMinimum: true }).expect(200);
    expect((await pay({ amount: lyd(1), requestId, belowMinimum: true }).expect(409)).body.error).toBe('already_done');
    const after = (await http().get(`/api/admin/money/sellers/${seller.id}`).set('Authorization', admin.auth).expect(200)).body;
    expect(after.cash).toBe(m.cash - lyd(1));
    // Two payouts at the same moment never pay more than is owed.
    const both = await Promise.all([pay({ amount: after.cash, belowMinimum: true }), pay({ amount: after.cash, belowMinimum: true })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 422]);
    expect((await books()).ok).toBe(true);
  });

  it('keeps staff accounts safe', async () => {
    const add = (body: object) => http().post('/api/admin/staff').set('Authorization', admin.auth).send(body);
    expect((await add({ phone: '0921111111', role: 'support' }).expect(409)).body.error).toBe('staff_is_customer');
    expect((await add({ phone: '0910000000', role: 'admin' }).expect(409)).body.error).toBe('staff_self');
    const staff = (await http().get('/api/admin/staff').set('Authorization', admin.auth)).body as { id: string; phone: string }[];
    const disp = staff.find((s) => s.phone === '+218910000001')!;
    await http().post(`/api/admin/staff/${admin.id}/suspend`).set('Authorization', admin.auth).expect(409);
    await http().post(`/api/admin/staff/${disp.id}/suspend`).set('Authorization', dispatcher).expect(403);
    await http().post(`/api/admin/staff/${disp.id}/suspend`).set('Authorization', admin.auth).expect(200);
    // Signed out: the refresh token no longer works and a new login is refused.
    const e164 = '+218910000001';
    await kv.del(`otp:cooldown:${e164}`);
    await http().post('/api/auth/otp/request').send({ phone: '0910000001', app: 'admin' }).expect(200);
    const code = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e)).find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
    expect((await http().post('/api/auth/otp/verify').send({ phone: '0910000001', app: 'admin', code }).expect(403)).body.error).toBe('account_suspended');
    await http().post(`/api/admin/staff/${disp.id}/activate`).set('Authorization', admin.auth).expect(200);
  });
});
