import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DispatchService } from '../src/dispatch/dispatch.service';
import { PricingService } from '../src/pricing/pricing.service';
import { signCurrentContractForAll } from './contract-helper';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const DRIVERS = Number(process.env.LOAD_DRIVERS ?? 1500);
const ORDERS = Number(process.env.LOAD_ORDERS ?? 200);
/** Rounds run every few seconds: one must finish well inside that, even on a slow CI machine. */
const ROUND_BUDGET_MS = Number(process.env.LOAD_BUDGET_MS ?? 4000);

/** Dispatch at city scale: a busy evening's drivers and orders, all at once. */
describeDb(`dispatch load: ${DRIVERS} drivers, ${ORDERS} waiting orders (e2e)`, () => {
  let app: INestApplication;
  let pool: Pool;
  let dispatch: DispatchService;
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });
    await pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL, REDIS_URL: 'redis://unused:6379', JWT_ACCESS_SECRET: 'a'.repeat(32), SUPER_ADMIN_PHONE: '0910000000', FILES_DIR: filesDir });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config, new MemoryKvStore())] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    dispatch = app.get(DispatchService);
    const admin = (await pool.query(`select id from users where role = 'super_admin' limit 1`)).rows[0].id;
    await app.get(PricingService).loadDraft(admin);

    // Drivers spread over greater Tripoli (about 20 x 12 km), mostly motorbikes, all fresh and online.
    await pool.query(
      `with d as (
         insert into users (phone, role, status)
         select '+21893' || lpad(g::text, 7, '0'), 'driver', 'active' from generate_series(1, $1) g
         returning id)
       insert into driver_profiles (user_id, vehicle_type, online, online_since, last_lat, last_lng, last_accuracy, last_location_at)
       select id, (case when random() < 0.8 then 'motorbike' else 'car' end)::vehicle_type, true, now(),
         32.80 + random() * 0.12, 13.05 + random() * 0.25, 10, now()
       from d`,
      [DRIVERS],
    );
    await signCurrentContractForAll(pool);
    // Sellers and their orders, waiting for a driver, with pickups across the same area.
    await pool.query(`insert into users (phone, role) select '+21892' || lpad(g::text, 7, '0'), 'seller' from generate_series(1, 50) g`);
    await pool.query(
      `insert into orders (seller_id, status, vehicle, pickup_zone_id, pickup_lat, pickup_lng, drop_lat, drop_lng, recipient_name, recipient_phone,
         payment_method, fee_payer, goods_amount, parcel_size, quote, created_at)
       select s.id, 'pending', (case when g % 5 = 0 then 'car' else 'motorbike' end)::vehicle_type, (select id from zones limit 1),
         32.80 + random() * 0.12, 13.05 + random() * 0.25, 32.80 + random() * 0.12, 13.05 + random() * 0.25,
         'R', '+218925550000', 'cash', 'seller', 0, 'shoebox', '{"driverShare": 7000}'::jsonb, now() - (g || ' seconds')::interval
       from generate_series(1, $1) g
       join lateral (select id from users where role = 'seller' order by id offset (g % 50) limit 1) s on true`,
      [ORDERS],
    );
  }, 120_000);

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  const openPerDriver = async () =>
    (await pool.query(`select coalesce(max(n), 0)::int as most from (select count(*) n from order_offers where status = 'open' group by driver_id) x`)).rows[0].most;

  it('offers every waiting order inside one round, quickly, never two offers to one driver', async () => {
    const t0 = performance.now();
    const sent = await dispatch.tick();
    const ms = performance.now() - t0;
    console.log(`first round: ${sent} offers for ${ORDERS} orders in ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(ROUND_BUDGET_MS);
    const offered = (await pool.query(`select count(distinct order_id)::int n from order_offers where status = 'open'`)).rows[0].n;
    // A few orders on the edge of town may have no free driver within the first radius yet.
    expect(offered).toBeGreaterThanOrEqual(ORDERS * 0.95);
    expect(sent).toBeLessThanOrEqual(ORDERS * 3);
    expect(await openPerDriver()).toBe(1);
  });

  it('a quiet round, with every offer still open, costs almost nothing', async () => {
    const t0 = performance.now();
    expect(await dispatch.tick()).toBe(0);
    const ms = performance.now() - t0;
    console.log(`quiet round: ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(ROUND_BUDGET_MS / 4);
  });

  it('when every offer runs out, the next round reaches new drivers and still keeps one offer each', async () => {
    const later = new Date(Date.now() + 60_000);
    // Positions stay fresh for the later clock.
    await pool.query(`update driver_profiles set last_location_at = $1`, [later]);
    const t0 = performance.now();
    const sent = await dispatch.tick(later);
    console.log(`second round: ${sent} offers in ${(performance.now() - t0).toFixed(0)} ms`);
    expect(performance.now() - t0).toBeLessThan(ROUND_BUDGET_MS);
    expect(sent).toBeGreaterThan(0);
    expect(await openPerDriver()).toBe(1);
    const repeat = await pool.query(`select order_id, driver_id from order_offers group by order_id, driver_id having count(*) > 1`);
    expect(repeat.rows).toHaveLength(0);
  });

  it('two rounds at once (two API servers) never double-offer', { timeout: 30_000 }, async () => {
    await pool.query(`update order_offers set status = 'expired' where status = 'open'`);
    const later = new Date(Date.now() + 120_000);
    await pool.query(`update driver_profiles set last_location_at = $1`, [later]);
    const results = await Promise.allSettled([dispatch.tick(later), dispatch.tick(later)]);
    expect(results.some((r) => r.status === 'fulfilled')).toBe(true);
    expect(await openPerDriver()).toBe(1);
  });

  it('many drivers accepting the same order: exactly one gets it', async () => {
    const [{ order_id }] = (await pool.query(`select order_id from order_offers where status = 'open' group by order_id order by count(*) desc limit 1`)).rows;
    // Give the order to more drivers than one round would, to make the race harder.
    await pool.query(`update order_offers set status = 'expired' where status = 'open' and driver_id in (select id from users where role = 'driver' order by id limit 20)`);
    const racers = (await pool.query(`select id from users where role = 'driver' order by id limit 20`)).rows.map((r) => r.id as string);
    const offers = (
      await pool.query(
        `insert into order_offers (order_id, driver_id, round, distance_meters, sent_at, expires_at)
         select $1, d, 99, 100, now(), now() + interval '1 minute' from unnest($2::uuid[]) d returning id, driver_id`,
        [order_id, racers],
      )
    ).rows;
    const results = await Promise.allSettled(offers.map((o) => dispatch.accept(o.driver_id, o.id)));
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const order = (await pool.query(`select status, driver_id from orders where id = $1`, [order_id])).rows[0];
    expect(order.status).toBe('assigned');
    expect(racers).toContain(order.driver_id);
  });
});
