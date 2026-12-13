import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lyd } from '@wasly/shared';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DEV_SMS_LOG_KEY } from '../src/sms/sms-sender';
import { TRIPOLI_SITES } from '../src/pricing/tripoli-draft';
import { DispatchService } from '../src/dispatch/dispatch.service';
import { signCurrentContract } from './contract-helper';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const site = (nameEn: string) => {
  const s = TRIPOLI_SITES.find((x) => x.nameEn === nameEn)!;
  return { lat: s.lat, lng: s.lng };
};

describeDb('managing sellers and drivers, special prices and the audit log (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  let dispatch: DispatchService;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  let admin: string;
  let support: string;
  let finance: string;
  let seller: { auth: string; id: string; refresh: string };
  let driver: { auth: string; id: string; refresh: string };

  async function login(phone: string, appName: string, expect = 200) {
    const e164 = `+218${phone.slice(1)}`;
    await kv.del(`otp:cooldown:${e164}`);
    await http().post('/api/auth/otp/request').send({ phone, app: appName }).expect(200);
    const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
    const code = entries.find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
    const res = await http().post('/api/auth/otp/verify').send({ phone, app: appName, code }).expect(expect);
    // Sellers accept the terms before ordering; every test seller has.
    if (appName === 'seller' && res.status === 200) await http().post('/api/me/terms').set('Authorization', `Bearer ${res.body.accessToken}`).send({ version: 1 }).expect(200);
    return { auth: `Bearer ${res.body.accessToken}`, id: res.body.user?.id as string, refresh: res.body.refreshToken as string, body: res.body };
  }

  async function newOrder(auth = seller.auth, expect = 201) {
    const [address] = (await http().get('/api/seller/addresses').set('Authorization', auth)).body;
    const res = await http()
      .post('/api/seller/orders')
      .set('Authorization', auth)
      .send({
        pickup: { addressId: address.id },
        drop: { point: site('Ben Ashour') },
        parcel: { size: 'shoebox' },
        vehicle: 'motorbike',
        paymentMethod: 'cash',
        feePayer: 'recipient',
        goodsAmount: lyd(100),
        recipient: { name: 'Mona', phone: '0925551234' },
      })
      .expect(expect);
    return res.body;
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
    admin = (await login('0910000000', 'admin')).auth;
    await http().post('/api/admin/zones/load-draft').set('Authorization', admin).expect(201);
    await http().post('/api/admin/staff').set('Authorization', admin).send({ phone: '0910000001', role: 'support', name: 'Sup' }).expect(201);
    await http().post('/api/admin/staff').set('Authorization', admin).send({ phone: '0910000002', role: 'finance', name: 'Fin' }).expect(201);
    support = (await login('0910000001', 'admin')).auth;
    finance = (await login('0910000002', 'admin')).auth;
    seller = await login('0921111111', 'seller');
    await http().put('/api/seller/profile').set('Authorization', seller.auth).send({ name: 'Huda', shopName: 'Huda Boutique', sellerType: 'shop' });
    await pool.query(`update users set name = 'Huda' where id = $1`, [seller.id]);
    await pool.query(`insert into seller_profiles (user_id, shop_name) values ($1, 'Huda Boutique') on conflict (user_id) do update set shop_name = 'Huda Boutique'`, [seller.id]);
    await http().post('/api/seller/addresses').set('Authorization', seller.auth).send({ label: 'Shop', ...site('Dahra') }).expect(201);
    driver = await login('0930000001', 'driver');
    await pool.query(`update users set status = 'active', name = 'Salem' where id = $1`, [driver.id]);
    await signCurrentContract(pool, driver.id);
    await pool.query(`update driver_profiles set vehicle_type = 'motorbike' where user_id = $1`, [driver.id]);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  it('lists and finds sellers, with their orders, and opens a seller file', async () => {
    const order = await newOrder();
    await newOrder();
    await http().post(`/api/seller/orders/${order.id}/cancel`).set('Authorization', seller.auth).send({ reason: 'test' }).expect(200);
    const list = (await http().get('/api/admin/sellers').set('Authorization', support).expect(200)).body;
    expect(list[0]).toMatchObject({ id: seller.id, shopName: 'Huda Boutique', orders: 2, orders30: 2, status: 'active', deal: null });
    expect((await http().get('/api/admin/sellers').query({ q: 'boutique' }).set('Authorization', support).expect(200)).body).toHaveLength(1);
    expect((await http().get('/api/admin/sellers').query({ q: '1111111' }).set('Authorization', support).expect(200)).body).toHaveLength(1);
    expect((await http().get('/api/admin/sellers').query({ q: 'nobody' }).set('Authorization', support).expect(200)).body).toHaveLength(0);
    await http().get('/api/admin/sellers').set('Authorization', seller.auth).expect(403);

    const file = (await http().get(`/api/admin/sellers/${seller.id}`).set('Authorization', finance).expect(200)).body;
    expect(file).toMatchObject({ addresses: 1, all: { orders: 2, cancelled: 1, delivered: 0 }, balance: { cash: 0, bank: 0 } });
    expect(file.recent).toHaveLength(2);
    expect(file.recent[0].amount).toBeGreaterThan(0);
    await http().get(`/api/admin/sellers/${driver.id}`).set('Authorization', admin).expect(404);
  });

  it('gives a seller a special price that new orders use', async () => {
    const before = (await newOrder()).quote;
    await http().put(`/api/admin/sellers/${seller.id}/deal`).set('Authorization', support).send({ deal: { kind: 'percent', value: 50 } }).expect(403);
    await http().put(`/api/admin/sellers/${seller.id}/deal`).set('Authorization', admin).send({ deal: { kind: 'percent', value: 50 } }).expect(200);
    const after = (await newOrder()).quote;
    expect(after.discount).toBe(Math.round(before.basePrice / 2));
    expect((await http().get(`/api/admin/sellers/${seller.id}`).set('Authorization', admin)).body.deal).toMatchObject({ kind: 'percent', value: 50 });
    await http().put(`/api/admin/sellers/${seller.id}/deal`).set('Authorization', admin).send({ deal: null }).expect(200);
    expect((await newOrder()).quote.discount).toBe(0);
  });

  it('suspends a seller: no new orders and no sign-in until reactivated', async () => {
    await http().post(`/api/admin/sellers/${seller.id}/suspend`).set('Authorization', support).send({ reason: 'Unpaid fees' }).expect(403);
    await http().post(`/api/admin/sellers/${seller.id}/suspend`).set('Authorization', admin).send({ reason: 'x' }).expect(400);
    const s = (await http().post(`/api/admin/sellers/${seller.id}/suspend`).set('Authorization', admin).send({ reason: 'Unpaid fees' }).expect(201)).body;
    expect(s).toMatchObject({ status: 'suspended', suspendedReason: 'Unpaid fees' });
    // Stopped at once, on any call, without waiting for the sign-in to expire.
    expect((await http().get('/api/seller/addresses').set('Authorization', seller.auth).expect(403)).body.error).toBe('account_suspended');
    await http().post('/api/auth/refresh').send({ refreshToken: seller.refresh }).expect(401);
    expect((await login('0921111111', 'seller', 403)).body.error).toBe('account_suspended');

    await http().post(`/api/admin/sellers/${seller.id}/activate`).set('Authorization', admin).expect(201);
    seller = await login('0921111111', 'seller');
    await newOrder();
  });

  it("shows a driver's work: offers, accepts, deliveries and earnings; suspending takes them offline", async () => {
    await http().put('/api/driver/online').set('Authorization', driver.auth).send({ online: true }).expect(200);
    await http().post('/api/driver/location').set('Authorization', driver.auth).send({ ...site('Dahra'), accuracy: 8 }).expect(204);
    await pool.query(`update orders set status = 'cancelled' where status = 'pending'`);
    const order = await newOrder();
    await dispatch.tick();
    const offer = (await http().get('/api/driver/work').set('Authorization', driver.auth)).body.offer;
    await http().post(`/api/driver/offers/${offer.id}/accept`).set('Authorization', driver.auth).expect(200);
    await pool.query(`update orders set status = 'delivered', picked_up_at = now(), delivered_at = now(), rating_stars = 4 where id = $1`, [order.id]);

    await http().get(`/api/admin/drivers/${driver.id}/performance`).set('Authorization', finance).expect(200);
    await http().get(`/api/admin/drivers/${driver.id}/performance`).set('Authorization', seller.auth).expect(403);
    const perf = (await http().get(`/api/admin/drivers/${driver.id}/performance`).set('Authorization', support).expect(200)).body;
    expect(perf).toMatchObject({ online: true, currentOrder: null, all: { orders: 1, delivered: 1, rating: 4, ratings: 1 }, last30: { offers: 1, accepted: 1, released: 0 } });
    expect(perf.last30.earnings).toBe(order.quote.driverShare);
    expect(perf.recent[0]).toMatchObject({ code: order.code, amount: order.quote.driverShare, ratingStars: 4 });

    // Suspended while an offer is open: offline, and the offer goes to someone else.
    const next = await newOrder();
    await dispatch.tick();
    await http().post(`/api/admin/drivers/${driver.id}/suspend`).set('Authorization', admin).send({ reason: 'Late cash' }).expect(200);
    const { rows } = await pool.query(`select status from order_offers where order_id = $1`, [next.id]);
    expect(rows.map((r) => r.status)).toEqual(['withdrawn']);
    expect((await http().get(`/api/admin/drivers/${driver.id}/performance`).set('Authorization', admin)).body.online).toBe(false);
  });

  it('keeps an audit log of who changed what, for admins only', async () => {
    await http().get('/api/admin/audit').set('Authorization', support).expect(403);
    const all = (await http().get('/api/admin/audit').set('Authorization', admin).expect(200)).body;
    const actions = all.entries.map((e: { action: string }) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['seller.deal', 'seller.suspend', 'seller.activate', 'driver.suspend', 'staff.upsert']));
    const suspend = all.entries.find((e: { action: string }) => e.action === 'seller.suspend');
    expect(suspend).toMatchObject({ actor: { role: 'super_admin' }, target: { kind: 'user', label: 'Huda Boutique', href: `/sellers/${seller.id}` }, data: { reason: 'Unpaid fees' } });

    const sellers = (await http().get('/api/admin/audit').query({ action: 'seller.' }).set('Authorization', admin).expect(200)).body;
    expect(sellers.entries.every((e: { action: string }) => e.action.startsWith('seller.'))).toBe(true);
    const byPhone = (await http().get('/api/admin/audit').query({ target: '0921111111' }).set('Authorization', admin).expect(200)).body;
    expect(byPhone.entries.map((e: { action: string }) => e.action).filter((a: string) => a.startsWith('seller.')).reverse()).toEqual(['seller.deal', 'seller.deal', 'seller.suspend', 'seller.activate']);
    const page = (await http().get('/api/admin/audit').query({ limit: 2 }).set('Authorization', admin).expect(200)).body;
    expect(page.entries).toHaveLength(2);
    const more = (await http().get('/api/admin/audit').query({ limit: 2, before: page.next }).set('Authorization', admin).expect(200)).body;
    expect(more.entries[0].id).not.toBe(page.entries[0].id);
  });
});
