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
import sharp from 'sharp';
import { signCurrentContract } from './contract-helper';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const site = (nameEn: string) => {
  const s = TRIPOLI_SITES.find((x) => x.nameEn === nameEn)!;
  return { lat: s.lat, lng: s.lng };
};

describeDb('reports (e2e)', () => {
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

  const balance = async (account: string, partyId: string) =>
    Number((await pool.query(`select coalesce(sum(amount), 0)::int as n from ledger_entries where account = $1 and party_id = $2`, [account, partyId])).rows[0].n);

  /** A new order, delivered by the test driver. */
  async function deliveredOrder() {
    await http().put('/api/driver/online').set('Authorization', driver.auth).send({ online: true }).expect(200);
    await http().post('/api/driver/location').set('Authorization', driver.auth).send({ ...site('Dahra'), accuracy: 8 }).expect(204);
    const order = await newOrder();
    await dispatch.tick();
    const offer = (await http().get('/api/driver/work').set('Authorization', driver.auth)).body.offer;
    await http().post(`/api/driver/offers/${offer.id}/accept`).set('Authorization', driver.auth).expect(200);
    await pool.query(`update orders set status = 'delivered', picked_up_at = now(), delivered_at = now() where id = $1`, [order.id]);
    return order;
  }

  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tripoli' }).format(new Date());

  it('counts orders, times, money and people for a period', async () => {
    await http().post('/api/admin/staff').set('Authorization', admin).send({ phone: '0910000003', role: 'dispatcher', name: 'Disp' }).expect(201);
    const dispatcher = (await login('0910000003', 'admin')).auth;

    const a = await deliveredOrder();
    await pool.query(
      `update orders set dispatch_started_at = created_at, assigned_at = created_at + interval '2 minutes', picked_up_at = created_at + interval '12 minutes',
        delivered_at = created_at + interval '40 minutes', rating_stars = 4 where id = $1`,
      [a.id],
    );
    await pool.query(`update orders set status = 'cancelled', cancelled_at = now() where status in ('pending', 'assigned') and id <> $1`, [a.id]);
    const b = await newOrder();
    await http().post(`/api/seller/orders/${b.id}/cancel`).set('Authorization', seller.auth).send({ reason: 'test' }).expect(200);
    // An order from last month is outside the period.
    const old = await newOrder();
    await pool.query(`update orders set created_at = now() - interval '40 days', status = 'cancelled' where id = $1`, [old.id]);

    const r = (await http().get('/api/admin/reports').query({ from: today, to: today }).set('Authorization', finance).expect(200)).body;
    expect(r.totals).toMatchObject({ orders: 2, delivered: 1, cancelled: 1, failed: 0, open: 0, successRate: 100, activeSellers: 1, newSellers: 1, activeDrivers: 1, rating: 4, ratings: 1 });
    expect(r.times).toEqual({ toAssign: 2, toPickup: 10, onTheRoad: 28, total: 40 });
    expect(r.days).toEqual([expect.objectContaining({ date: today, orders: 2, delivered: 1, cancelled: 1 })]);
    expect(r.hours.reduce((s: number, n: number) => s + n, 0)).toBe(2);
    expect(r.money).toMatchObject({ deliveryValue: a.quote.delivery, driverEarnings: a.quote.driverShare, revenueDeliveries: 0 });
    expect(r.sellers[0]).toMatchObject({ id: seller.id, name: 'Huda Boutique', orders: 2, delivered: 1 });
    expect(r.drivers[0]).toMatchObject({ id: driver.id, delivered: 1, rating: 4, onTheRoad: 28 });

    // The ledger's revenue lands in the money figures and on its day.
    await http().post('/api/admin/money/adjust').set('Authorization', admin).send({ account: 'seller_cash', partyId: seller.id, amount: -lyd(3), note: 'Test fee' }).expect(200);
    const r2 = (await http().get('/api/admin/reports').query({ from: today, to: today }).set('Authorization', admin).expect(200)).body;
    expect(r2.money.revenue).toBe(r.money.revenue + lyd(3));
    expect(r2.money.revenueOther).toBe(r.money.revenueOther + lyd(3));
    expect(r2.days[0].revenue).toBe(r2.money.revenue);

    // Dispatchers see the work but not the money; support and sellers see neither.
    const d = (await http().get('/api/admin/reports').query({ from: today, to: today }).set('Authorization', dispatcher).expect(200)).body;
    expect(d.money).toBeNull();
    expect(d.days[0].revenue).toBeNull();
    await http().get('/api/admin/reports').query({ from: today, to: today }).set('Authorization', support).expect(403);
    await http().get('/api/admin/reports').query({ from: today, to: today }).set('Authorization', seller.auth).expect(403);
    await http().get('/api/admin/reports').query({ from: '2026-12-09', to: '2026-12-01' }).set('Authorization', admin).expect(400);
    await http().get('/api/admin/reports').query({ from: '2024-01-01', to: '2026-01-01' }).set('Authorization', admin).expect(400);

    // A month with a gap still has every day.
    const month = (await http().get('/api/admin/reports').query({ from: '2026-11-01', to: '2026-11-30' }).set('Authorization', admin).expect(200)).body;
    expect(month.days).toHaveLength(30);
  });

  it('exports the orders as a spreadsheet', async () => {
    const res = await http().get('/api/admin/reports/orders.csv').query({ from: today, to: today }).set('Authorization', admin).expect(200);
    expect(res.headers['content-type']).toContain('text/csv');
    const lines = res.text.replace(/^﻿/, '').trim().split('\r\n');
    expect(lines[0]).toContain('wasly_keeps_lyd');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toMatch(/^WS-\d+,/);
    const disp = await http().get('/api/admin/reports/orders.csv').query({ from: today, to: today }).set('Authorization', (await login('0910000003', 'admin')).auth).expect(200);
    expect(disp.text).not.toContain('wasly_keeps_lyd');
  });
});
