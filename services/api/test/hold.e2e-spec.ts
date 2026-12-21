import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_FEATURE_SETTINGS, FeatureKey, lyd } from '@wasly/shared';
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

/** Tripoli clock time, this many minutes from now. */
const tripoliClock = (minutes: number) => {
  const d = new Date(Date.now() + 2 * 3600_000 + minutes * 60_000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};

describeDb('held orders: shop hours and handling (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  let dispatch: DispatchService;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  type Who = { auth: string; id: string };
  let admin: Who;
  let shop: Who;
  let driver: Who;
  let addressId: string;

  async function login(phone: string, appName: string): Promise<Who> {
    const e164 = `+218${phone.slice(1)}`;
    await kv.del(`otp:cooldown:${e164}`);
    await http().post('/api/auth/otp/request').send({ phone, app: appName }).expect(200);
    const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
    const code = entries.find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
    const res = await http().post('/api/auth/otp/verify').send({ phone, app: appName, code }).expect(200);
    if (appName === 'seller') await http().post('/api/me/terms').set('Authorization', `Bearer ${res.body.accessToken}`).send({ version: 1 }).expect(200);
    return { auth: `Bearer ${res.body.accessToken}`, id: res.body.user.id as string };
  }

  const switches = (on: FeatureKey[]) =>
    http()
      .put('/api/admin/settings/features')
      .set('Authorization', admin.auth)
      .send({
        ...DEFAULT_FEATURE_SETTINGS,
        switches: { ...DEFAULT_FEATURE_SETTINGS.switches, ...Object.fromEntries(on.map((f) => [f, { mode: 'chosen', chosen: [shop.id] }])) },
      })
      .expect(200);

  const order = (extra: Record<string, unknown> = {}) =>
    http()
      .post('/api/seller/orders')
      .set('Authorization', shop.auth)
      .send({
        pickup: { addressId },
        drop: { point: site('Ben Ashour') },
        parcel: { size: 'shoebox' },
        vehicle: 'motorbike',
        paymentMethod: 'cash',
        feePayer: 'seller',
        goodsAmount: lyd(20),
        recipient: { name: 'Sara', phone: '0925551234' },
        ...extra,
      });

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });
    await pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL, REDIS_URL: 'redis://unused:6379', JWT_ACCESS_SECRET: 'a'.repeat(32), SUPER_ADMIN_PHONE: '0910000000', FILES_DIR: filesDir });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config, kv)] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    dispatch = app.get(DispatchService);
    admin = await login('0910000000', 'admin');
    await http().post('/api/admin/zones/load-draft').set('Authorization', admin.auth).expect(201);

    shop = await login('0921300001', 'seller');
    // Open every day for one hour, starting two hours from now: closed right now.
    const hours = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, open: tripoliClock(120), close: tripoliClock(180) }));
    const res = await http()
      .post('/api/seller/addresses')
      .set('Authorization', shop.auth)
      .send({ label: 'Main', ...site('Dahra'), hours, handling: ['fragile'] })
      .expect(201);
    addressId = res.body.id;

    driver = await login('0911300001', 'driver');
    await pool.query(`update users set status = 'active', name = 'Ali' where id = $1`, [driver.id]);
    await signCurrentContract(pool, driver.id);
    await pool.query(`update driver_profiles set vehicle_type = 'motorbike' where user_id = $1`, [driver.id]);
    await http().put('/api/driver/online').set('Authorization', driver.auth).send({ online: true }).expect(200);
    await http().post('/api/driver/location').set('Authorization', driver.auth).send({ ...site('Dahra'), accuracy: 8 }).expect(204);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  it('ignores the hours and handling while the switches are off', async () => {
    const res = await order({ handling: ['no_open', 'inspect'] }).expect(201);
    expect(res.body.readyFrom).toBeNull();
    expect(res.body.handling).toEqual([]);
    await pool.query(`update orders set status = 'cancelled' where id = $1`, [res.body.id]);
  });

  it('tells a closed shop when it opens, and holds the order until then', async () => {
    await switches(['shopHours', 'handling']);
    const closed = await order().expect(409);
    expect(closed.body.error).toBe('shop_closed');
    const opensAt = new Date(closed.body.opensAt).getTime();
    expect(Math.abs(opensAt - (Date.now() + 120 * 60_000))).toBeLessThan(2 * 60_000);

    const held = await order({ sendAtOpening: true }).expect(201);
    expect(new Date(held.body.readyFrom).getTime()).toBe(opensAt);
    // The address's default handling comes with it.
    expect(held.body.handling).toEqual(['fragile']);

    // Not yet: no offer, and the tower shows it as scheduled, not searching.
    expect(await dispatch.tick()).toBe(0);
    const tower = (await http().get('/api/admin/tower').set('Authorization', admin.auth).expect(200)).body;
    const card = tower.orders.find((o: { id: string }) => o.id === held.body.id);
    expect(card.readyFrom).not.toBeNull();
    expect(tower.kpis.searching).toBe(0);

    // Within the lead time (10 minutes by default): it goes to drivers.
    await pool.query(`update orders set ready_from = now() + interval '20 minutes' where id = $1`, [held.body.id]);
    expect(await dispatch.tick()).toBe(0);
    await pool.query(`update orders set ready_from = now() + interval '5 minutes' where id = $1`, [held.body.id]);
    expect(await dispatch.tick()).toBe(1);
    const offer = (await http().get('/api/driver/work').set('Authorization', driver.auth).expect(200)).body.offer;
    expect(offer.orderId).toBe(held.body.id);
    expect(offer.handling).toEqual(['fragile']);
    const events = await pool.query(`select type from order_events where order_id = $1 order by at`, [held.body.id]);
    expect(events.rows.map((r) => r.type)).toEqual(['created', 'held', 'released_hold']);
  });

  it('refuses handling options that clash, and takes the ones the shop picked', async () => {
    await switches(['handling']);
    expect((await order({ handling: ['no_open', 'inspect'] }).expect(422)).body.error).toBe('handling_clash');
    const res = await order({ handling: ['documents'] }).expect(201);
    expect(res.body.handling).toEqual(['documents']);
    expect(res.body.readyFrom).toBeNull();

    // The office can list only the orders with one handling option.
    const docs = await http().get('/api/admin/orders?handling=documents').set('Authorization', admin.auth).expect(200);
    expect(docs.body.orders.map((o: { id: string }) => o.id)).toEqual([res.body.id]);
    await http().get('/api/admin/orders?handling=nonsense').set('Authorization', admin.auth).expect(400);
  });
});
