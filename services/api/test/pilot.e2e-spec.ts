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
import { PilotService } from '../src/pilot/pilot.service';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const site = (nameEn: string) => {
  const s = TRIPOLI_SITES.find((x) => x.nameEn === nameEn)!;
  return { lat: s.lat, lng: s.lng };
};

describeDb("pilot scorecard: the plan's targets, week by week (e2e)", () => {
  let app: INestApplication;
  let pool: Pool;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  type Who = { auth: string; id: string };
  let admin: Who;

  async function login(phone: string, appName: string): Promise<Who> {
    const e164 = `+218${phone.slice(1)}`;
    await kv.del(`otp:cooldown:${e164}`);
    await http().post('/api/auth/otp/request').send({ phone, app: appName }).expect(200);
    const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
    const code = entries.find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
    const res = await http().post('/api/auth/otp/verify').send({ phone, app: appName, code }).expect(200);
    // Sellers accept the terms before ordering; every test seller has.
    if (appName === 'seller' && res.status === 200) await http().post('/api/me/terms').set('Authorization', `Bearer ${res.body.accessToken}`).send({ version: 1 }).expect(200);
    return { auth: `Bearer ${res.body.accessToken}`, id: res.body.user.id as string };
  }

  async function order(seller: Who) {
    const list = (await http().get('/api/seller/addresses').set('Authorization', seller.auth)).body;
    const address = (Array.isArray(list) ? list : list.addresses)[0] ?? (await http().post('/api/seller/addresses').set('Authorization', seller.auth).send({ label: 'Shop', ...site('Dahra') }).expect(201)).body;
    return (
      await http()
        .post('/api/seller/orders')
        .set('Authorization', seller.auth)
        .send({ pickup: { addressId: address.id }, drop: { point: site('Ben Ashour') }, parcel: { size: 'shoebox' }, vehicle: 'motorbike', paymentMethod: 'cash', feePayer: 'seller', goodsAmount: lyd(20), recipient: { name: 'Sara', phone: '0925551234' } })
        .expect(201)
    ).body as { id: string };
  }

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });
    await pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL, REDIS_URL: 'redis://unused:6379', JWT_ACCESS_SECRET: 'a'.repeat(32), SUPER_ADMIN_PHONE: '0910000000', FILES_DIR: filesDir });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config, kv)] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    admin = await login('0910000000', 'admin');
    await http().post('/api/admin/zones/load-draft').set('Authorization', admin.auth).expect(201);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  // Tripoli is UTC+2 all year.
  const at = (day: string, time: string) => new Date(`${day}T${time}:00+02:00`);
  async function shape(id: string, set: Record<string, unknown>) {
    const keys = Object.keys(set);
    await pool.query(`update orders set ${keys.map((k, i) => `${k} = $${i + 2}`).join(', ')} where id = $1`, [id, ...keys.map((k) => set[k])]);
  }

  it('measures a week against the targets, saves it once when it closes, and tells the super admin', async () => {
    const seller = await login('0921000001', 'seller');
    const other = await login('0921000002', 'seller');
    const driver = await login('0931000001', 'driver');
    const [a, b, c, d] = [await order(seller), await order(seller), await order(seller), await order(seller)];
    const e = await order(other);

    // The week of Saturday 7 November 2026.
    await shape(a.id, { status: 'delivered', driver_id: driver.id, created_at: at('2026-11-07', '10:00'), dispatch_started_at: at('2026-11-07', '10:00'), assigned_at: at('2026-11-07', '10:02'), delivered_at: at('2026-11-07', '10:52'), rating_stars: 5 });
    await shape(b.id, { status: 'delivered', driver_id: driver.id, created_at: at('2026-11-08', '10:00'), dispatch_started_at: at('2026-11-08', '10:00'), assigned_at: at('2026-11-08', '10:04'), delivered_at: at('2026-11-08', '11:04'), rating_stars: 4 });
    await shape(c.id, { status: 'failed', driver_id: driver.id, created_at: at('2026-11-09', '10:00'), dispatch_started_at: at('2026-11-09', '10:00'), assigned_at: at('2026-11-09', '10:01') });
    // Cancelled by the seller after 2 minutes: not held against the driver search.
    await shape(d.id, { status: 'cancelled', created_at: at('2026-11-09', '12:00'), dispatch_started_at: at('2026-11-09', '12:00'), cancelled_at: at('2026-11-09', '12:02') });
    // Nobody took it in half an hour.
    await shape(e.id, { status: 'cancelled', created_at: at('2026-11-10', '12:00'), dispatch_started_at: at('2026-11-10', '12:00'), cancelled_at: at('2026-11-10', '12:30') });
    for (const o of [a, b, c]) await pool.query(`insert into order_events (order_id, type, actor_id, at) values ($1, 'assigned', $2, $3)`, [o.id, driver.id, at('2026-11-09', '09:00')]);
    await pool.query(`insert into order_events (order_id, type, actor_id, data, at) values ($1, 'released', $2, '{"reason":"vehicle"}', $3)`, [c.id, driver.id, at('2026-11-09', '09:30')]);
    await pool.query(`insert into order_events (order_id, type, actor_id, data, at) values ($1, 'released', $2, '{"by":"office"}', $3)`, [c.id, admin.id, at('2026-11-09', '09:40')]);
    // 50 dinars held for 10 days, well past the 48-hour deadline.
    await pool.query(`update driver_profiles set cash_owed = 50000, cash_owed_since = $2 where user_id = $1`, [driver.id, at('2026-11-04', '10:00')]);

    const pilot = app.get(PilotService);
    const close = at('2026-11-14', '08:00');
    const week = (await pilot.closeLastWeek(close))!;
    expect(week.start).toBe('2026-11-07');
    expect(week.end).toBe('2026-11-13');
    expect(week.current).toBe(false);
    const m = week.metrics;
    expect(m.acceptMinutes).toEqual({ value: 2, sample: 3, status: 'met' });
    expect(m.foundDriver).toEqual({ value: 75, sample: 4, status: 'missed' });
    expect(m.deliveryMinutes).toEqual({ value: 55, sample: 2, status: 'met' });
    expect(m.deliverySuccess).toMatchObject({ value: 66.7, sample: 3, status: 'missed' });
    expect(m.driverRelease).toMatchObject({ value: 33.3, sample: 3, status: 'missed' });
    expect(m.driverDaily).toEqual({ value: 1, sample: 2, status: 'missed' });
    expect(m.sellerRepeat).toEqual({ value: 50, sample: 2, status: 'missed' });
    expect(m.cashOverdue).toMatchObject({ value: 50000, status: 'missed' });
    expect(m.rating).toEqual({ value: 4.5, sample: 2, status: 'met' });
    expect(week.met).toBe(3);
    expect(week.measured).toBe(9);
    expect(week.volume).toEqual({ orders: 5, delivered: 2, sellers: 2, drivers: 1 });

    // Saved once; the super admin got one SMS.
    expect(await pilot.closeLastWeek(close)).toBeNull();
    const texts = (await kv.list(DEV_SMS_LOG_KEY)).map((x) => JSON.parse(x)).filter((x: { message: string }) => x.message.includes('2026-11-07'));
    expect(texts).toHaveLength(1);
    expect(texts[0].phone).toBe('+218910000000');

    // The dashboard shows the week, judged against today's targets: easier targets turn it green.
    const view = await pilot.view(8, close);
    expect(view.weeks[1].start).toBe('2026-11-07');
    const easier = { ...view.settings, targets: { ...view.settings.targets, foundDriver: 70, cashOverdue: 60000 } };
    await http().put('/api/admin/pilot/settings').set('Authorization', admin.auth).send(easier).expect(200);
    const after = await pilot.view(8, close);
    expect(after.weeks[1].metrics.foundDriver.status).toBe('met');
    expect(after.weeks[1].metrics.cashOverdue.status).toBe('met');
    expect(after.weeks[1].met).toBe(5);
    // The saved numbers themselves never change.
    expect(after.weeks[1].metrics.foundDriver.value).toBe(75);
  });

  it('is for managers; only the super admin sets the targets', async () => {
    const seller = await login('0921000003', 'seller');
    expect((await http().get('/api/admin/pilot').set('Authorization', seller.auth)).status).toBe(403);
    const view = (await http().get('/api/admin/pilot?weeks=4').set('Authorization', admin.auth).expect(200)).body;
    expect(view.weeks[0].current).toBe(true);
    const bad = { ...view.settings, targets: { ...view.settings.targets, foundDriver: 140 } };
    await http().put('/api/admin/pilot/settings').set('Authorization', admin.auth).send(bad).expect(400);
  });
});
