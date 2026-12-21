import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_FEATURE_SETTINGS, lyd } from '@wasly/shared';
import { CardsService } from '../src/reports/cards.service';
import { DemandService } from '../src/reports/demand.service';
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

describeDb('cards and demand (e2e)', () => {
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

  const turnOn = (...keys: string[]) =>
    http()
      .put('/api/admin/settings/features')
      .set('Authorization', admin)
      .send({ ...DEFAULT_FEATURE_SETTINGS, switches: { ...DEFAULT_FEATURE_SETTINGS.switches, ...Object.fromEntries(keys.map((k) => [k, { mode: 'everyone', chosen: [] }])) } })
      .expect(200);
  const cards = () => app.get(CardsService);
  const mine = async (auth: string) => (await http().get('/api/me/cards').set('Authorization', auth).expect(200)).body;

  /** `n` finished copies of a real order, delivered 30 minutes after being made. */
  async function copies(id: string, n: number, first: string, o: { stars?: number; gapHours?: number; minutes?: number } = {}) {
    const cols = (await pool.query(`select column_name as c from information_schema.columns where table_name = 'orders' and is_generated = 'NEVER' and column_name not in ('id', 'number', 'created_at', 'delivered_at', 'rated_at', 'rating_stars', 'track_token', 'location_token', 'status', 'location_shared_at', 'driver_id')`)).rows.map((r) => `"${r.c}"`).join(', ');
    await pool.query(
      `insert into orders (${cols}, created_at, location_shared_at, delivered_at, rated_at, rating_stars, status, driver_id)
       select ${cols}, t, t, t + make_interval(mins => $5), t + interval '1 hour', $4::int, 'delivered', $7
       from orders, lateral (select $3::timestamptz + make_interval(hours => i * $6) as t from generate_series(0, $2::int - 1) i) s where id = $1`,
      [id, n, first, o.stars ?? null, o.minutes ?? 30, o.gapHours ?? 1, driver.id],
    );
  }
  let order: { id: string };

  it('gives nothing while the switches are off', async () => {
    order = await deliveredOrder();
    expect(await cards().run()).toBe(0);
    expect((await mine(seller.auth)).cards).toEqual([]);
    await http().get('/api/driver/demand').set('Authorization', driver.auth).expect(403);
  });

  it('makes the shop month card once, on the 1st from 10:00, with the right numbers', async () => {
    await turnOn('shopCards');
    await pool.query(`update orders set status = 'cancelled' where id = $1`, [order.id]);
    // October: 10 deliveries. November: 12, of them 9 in 30 minutes and 3 in 3 hours; all to one zone.
    await copies(order.id, 10, '2026-10-05T08:00:00Z');
    await copies(order.id, 9, '2026-11-03T08:00:00Z', { stars: 5 });
    await copies(order.id, 3, '2026-11-10T08:00:00Z', { stars: 4, minutes: 180 });
    expect(await cards().run(new Date('2026-12-01T07:59:00Z'))).toBe(0);
    expect(await cards().run(new Date('2026-12-01T08:00:00Z'))).toBe(1);
    expect(await cards().run(new Date('2026-12-01T08:15:00Z'))).toBe(0);
    const { cards: list } = await mine(seller.auth);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ kind: 'shop_month', period: '2026-11', name: 'Huda Boutique', month: { deliveries: 12, onTime: 75, minutes: 68, stars: 4.8, change: 20 } });
    expect(list[0].month.areas).toEqual([expect.objectContaining({ nameEn: 'Ben Ashour' })]);

    // The link shows the card, with nothing about a customer.
    const pub = await http().get(`/api/public/cards/${list[0].token}`).expect(200);
    expect(pub.body).toEqual(list[0]);
    expect(JSON.stringify(pub.body)).not.toMatch(/Mona|925551234|551234/);
    await http().get(`/api/public/cards/${'x'.repeat(24)}`).expect(404);

    const g = (await http().get('/api/admin/reports/cards?month=2026-11').set('Authorization', finance).expect(200)).body;
    expect(g.shops).toEqual([expect.objectContaining({ id: seller.id, name: 'Huda Boutique', token: list[0].token })]);
    await http().get('/api/admin/reports/cards?month=2026-11').set('Authorization', support).expect(403);
    await http().get('/api/admin/reports/cards?month=2026-13').set('Authorization', admin).expect(400);
  });

  it('gives the 100th-delivery card once, dated by that delivery', async () => {
    await copies(order.id, 78, '2026-11-20T00:00:00Z');
    expect(await cards().run(new Date('2026-12-02T10:00:00Z'))).toBe(1);
    expect(await cards().run(new Date('2026-12-02T10:15:00Z'))).toBe(0);
    const c = (await mine(seller.auth)).cards.find((x: { kind: string }) => x.kind === 'shop_count');
    expect(c).toMatchObject({ count: 100, earnedAt: '2026-11-23T05:30:00.000Z' });
  });

  it('gives each driver card once: counts, a five-star week and a month with no give-backs', async () => {
    await turnOn('driverMilestones');
    // Saturday 5 to Friday 11 December: ten ratings, all 5.
    await copies(order.id, 10, '2026-12-05T08:00:00Z', { stars: 5 });
    const at = new Date('2026-12-12T10:00:00Z');
    // 110 deliveries: the 1st, 50th and 100th; the star week; November without a give-back.
    expect(await cards().run(at)).toBe(5);
    expect(await cards().run(at)).toBe(0);
    const m = await mine(driver.auth);
    expect(m.cards.map((c: { kind: string; count: number }) => `${c.kind}${c.count ?? ''}`).sort()).toEqual(['driver_clean_month', 'driver_count1', 'driver_count100', 'driver_count50', 'driver_star_week']);
    expect(m.fullName).toBe(false);

    // One rating below 5 and the next week is no star week; a counted give-back spoils the month, a shop's fault doesn't.
    await copies(order.id, 11, '2026-12-13T08:00:00Z', { stars: 5 });
    await pool.query(`update orders set rating_stars = 4 where id = (select id from orders where created_at = '2026-12-13T08:00:00Z')`);
    const event = (reason: string) => pool.query(`insert into order_events (order_id, type, actor_id, data, at) values ($1, 'released', $2, $3, '2026-12-14T10:00:00Z')`, [order.id, driver.id, { reason }]);
    await event('other');
    expect(await cards().run(new Date('2027-01-02T10:00:00Z'))).toBe(0);
    await pool.query(`update order_events set data = '{"reason":"bad_packaging"}' where type = 'released'`);
    expect(await cards().run(new Date('2027-01-02T10:00:00Z'))).toBe(1);
  });

  it('shows the first name unless the driver chooses the full one, and tells each person once', async () => {
    await pool.query(`update users set name = 'Salem Ali Omar' where id = $1`, [driver.id]);
    const token = (await mine(driver.auth)).cards[0].token;
    expect((await http().get(`/api/public/cards/${token}`).expect(200)).body.name).toBe('Salem');
    await http().put('/api/driver/cards/name').set('Authorization', driver.auth).send({ fullName: true }).expect(200);
    expect((await http().get(`/api/public/cards/${token}`).expect(200)).body.name).toBe('Salem Ali Omar');
    await http().put('/api/driver/cards/name').set('Authorization', seller.auth).send({ fullName: true }).expect(403);
  });

  it('gives a milestone right after the delivery that reaches it', async () => {
    await pool.query(`delete from share_cards; delete from order_events; delete from ledger_entries; delete from order_offers; delete from orders`);
    cards().afterDelivery(seller.id, driver.id);
    await new Promise((r) => setTimeout(r, 200));
    expect((await mine(driver.auth)).cards).toEqual([]);
    order = await deliveredOrder();
    cards().afterDelivery(seller.id, driver.id);
    await vi.waitFor(async () => expect((await mine(driver.auth)).cards.map((c: { count: number }) => c.count)).toEqual([1]));
  });

  it('forecasts demand from the same weekday and hour, plus the orders waiting', async () => {
    await turnOn('demandMap');
    const now = new Date();
    const slot = Math.floor(now.getTime() / 600_000) * 600_000;
    const ago = (weeks: number, minutes: number) => new Date(slot - weeks * 7 * 86_400_000 + minutes * 60_000).toISOString();
    await pool.query(`update orders set status = 'cancelled', created_at = $1`, [ago(4, -60 * 24)]);
    // By hand: 3 + 0 + 2 + 1 in the hour, over four weeks = 1.5. Outside the hour: not counted.
    await copies(order.id, 3, ago(1, 5), { gapHours: 0 });
    await copies(order.id, 2, ago(3, 59), { gapHours: 0 });
    await copies(order.id, 1, ago(4, 0), { gapHours: 0 });
    await copies(order.id, 4, ago(2, 60), { gapHours: 0 });
    await copies(order.id, 4, ago(1, -1), { gapHours: 0 });
    await http().put('/api/driver/online').set('Authorization', driver.auth).send({ online: false });
    await newOrder();
    const held = await newOrder();
    await pool.query(`update orders set ready_from = now() + interval '5 hours' where id = $1`, [held.id]);
    const d = await app.get(DemandService).view(new Date(slot));
    const top = d.zones[0];
    expect(top).toMatchObject({ nameEn: 'Dahra', expected: 1.5, waiting: 1, level: 2 });
    expect(d.zones.slice(1).every((z) => z.expected === 0 && z.waiting === 0 && z.level === 0)).toBe(true);
    const body = (await http().get('/api/driver/demand').set('Authorization', driver.auth).expect(200)).body;
    expect(Object.keys(body.zones[0]).sort()).toEqual(['expected', 'id', 'level', 'nameAr', 'nameEn', 'polygon', 'waiting']);
  });

  it('shows the office demand by day and hour, and where no driver came', async () => {
    const o = await newOrder();
    // Saturday 5 December 2026, 14:20 in Tripoli.
    await pool.query(`update orders set created_at = '2026-12-05T12:20:00Z', status = 'cancelled', no_driver_at = '2026-12-05T12:40:00Z' where id = $1`, [o.id]);
    const r = (await http().get('/api/admin/reports?from=2026-12-05&to=2026-12-05').set('Authorization', admin).expect(200)).body;
    expect(r.week[0][14]).toBe(1);
    expect(r.week.flat().reduce((a: number, b: number) => a + b, 0)).toBe(1);
    expect(r.noDriver).toEqual([expect.objectContaining({ nameEn: 'Dahra', orders: 1 })]);
  });
});
