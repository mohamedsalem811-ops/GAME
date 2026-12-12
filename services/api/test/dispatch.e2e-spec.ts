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
import { signCurrentContract } from './contract-helper';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const site = (nameEn: string) => {
  const s = TRIPOLI_SITES.find((x) => x.nameEn === nameEn)!;
  return { lat: s.lat, lng: s.lng };
};
/** About `m` metres north of a place. */
const north = (p: { lat: number; lng: number }, m: number) => ({ lat: p.lat + m / 111_000, lng: p.lng });

describeDb('dispatch: online drivers, offers and accepting (e2e)', () => {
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

  async function newOrder(vehicle = 'motorbike') {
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
        goodsAmount: lyd(100),
        recipient: { name: 'Sara', phone: '0925551234' },
      })
      .expect(201);
    return res.body as { id: string; code: string };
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

  it('lets only registered drivers go online', async () => {
    const pending = await login('0930000009', 'driver');
    const res = await http().put('/api/driver/online').set('Authorization', pending.auth).send({ online: true }).expect(403);
    expect(res.body.error).toBe('driver_not_active');
    await http().post('/api/driver/location').set('Authorization', pending.auth).send(site('Dahra')).expect(403);
  });

  it('offers a new order to the nearest free drivers with the right vehicle, and one of two accepting at once wins', async () => {
    const dahra = site('Dahra');
    await driver('A', '0930000001', 'motorbike', north(dahra, 400));
    await driver('B', '0930000002', 'motorbike', north(dahra, 900));
    await driver('C', '0930000003', 'motorbike', north(dahra, 1800));
    await driver('D', '0930000004', 'motorbike', north(dahra, 2500)); // fourth nearest: waits for the next round
    await driver('Far', '0930000005', 'motorbike', site('Souq Al Juma')); // about 5 km away
    await driver('Car', '0930000006', 'car', north(dahra, 100)); // wrong vehicle
    await driver('Stale', '0930000007', 'motorbike', north(dahra, 50));
    await pool.query(`update driver_profiles set last_location_at = now() - interval '10 minutes' where user_id = $1`, [d.Stale.id]);

    const order = await newOrder();
    expect(await dispatch.tick()).toBe(3);
    expect(await offeredTo(order.id)).toEqual(['A', 'B', 'C']);

    const offer = (await work('A')).offer;
    expect(offer).toMatchObject({ orderId: order.id, code: order.code, vehicle: 'motorbike', totalSeconds: 30 });
    expect(offer.earnings).toBeGreaterThan(0);
    expect(offer.cashToCollect).toBeGreaterThan(lyd(100)); // the goods plus the delivery fee
    expect(offer.toPickupMeters).toBeGreaterThan(300);
    expect(offer.toPickupMeters).toBeLessThan(500);
    expect(offer.secondsLeft).toBeGreaterThan(25);
    expect(offer.pickupZone.nameEn).toBe('Dahra');
    expect(offer.dropZone.nameEn).toBe('Ben Ashour');
    // Exact addresses and phone numbers stay hidden until a driver accepts.
    expect(JSON.stringify(offer)).not.toContain('925551234');
    expect((await work('Car')).offer).toBeNull();

    // A and B accept at the same moment: exactly one gets it.
    const offerB = (await work('B')).offer;
    const [ra, rb] = await Promise.all([
      http().post(`/api/driver/offers/${offer.id}/accept`).set('Authorization', d.A.auth),
      http().post(`/api/driver/offers/${offerB.id}/accept`).set('Authorization', d.B.auth),
    ]);
    expect([ra.status, rb.status].sort()).toEqual([200, 409]);
    const [winner, loser] = ra.status === 200 ? [ra, rb] : [rb, ra];
    expect(loser.body.error).toBe('offer_gone');
    expect(winner.body).toMatchObject({ orderId: order.id, status: 'assigned', recipient: { phone: '+218925551234' } });
    expect(await offeredTo(order.id, 'accepted')).toHaveLength(1);
    expect((await work('C')).offer).toBeNull(); // C's offer closed: someone took it

    const seen = await http().get(`/api/seller/orders/${order.id}`).set('Authorization', seller).expect(200);
    expect(seen.body.status).toBe('assigned');
    expect(['A', 'B']).toContain(seen.body.driver.name);

    // The winner has a job now, so the next order skips them.
    const winnerKey = seen.body.driver.name as 'A' | 'B';
    const job = await work(winnerKey);
    expect(job.job.orderId).toBe(order.id);
    const next = await newOrder();
    await dispatch.tick();
    expect(await offeredTo(next.id)).not.toContain(winnerKey);
    expect(await offeredTo(next.id)).toHaveLength(3);
  });

  it('moves on after a rejection or when time runs out, widens the search, and raises an alert', async () => {
    await pool.query(`update order_offers set status = 'expired' where status = 'open'`);
    await pool.query(`update orders set status = 'cancelled' where status = 'pending'`);
    const order = await newOrder();
    await dispatch.tick();
    const first = await offeredTo(order.id, 'open');
    expect(first.length).toBeGreaterThan(0);
    expect(first).not.toContain('Far');

    // Everyone in the first circle says no; each refusal sends the order to the next driver.
    for (let round = 0; round < 5; round++) {
      const open = await offeredTo(order.id, 'open');
      if (!open.length) break;
      for (const name of open) {
        const offer = (await work(name)).offer;
        await http().post(`/api/driver/offers/${offer.id}/reject`).set('Authorization', d[name].auth).expect(204);
      }
      await dispatch.tick();
    }
    expect(await offeredTo(order.id, 'rejected')).toEqual(expect.arrayContaining(first));
    // Nobody else is within 3 km, until the circle grows with time.
    expect(await offeredTo(order.id, 'open')).toEqual([]);
    await pool.query(`update orders set dispatch_started_at = now() - interval '35 seconds' where id = $1`, [order.id]);
    await dispatch.tick();
    expect(await offeredTo(order.id, 'open')).toEqual(['Far']);

    // Far does not answer in time.
    await pool.query(`update order_offers set expires_at = now() - interval '1 second' where order_id = $1 and status = 'open'`, [order.id]);
    await pool.query(`update orders set dispatch_started_at = now() - interval '6 minutes' where id = $1`, [order.id]);
    await dispatch.tick();
    expect(await offeredTo(order.id, 'expired')).toEqual(['Far']);
    const alerted = await http().get(`/api/admin/orders/${order.id}`).set('Authorization', admin).expect(200);
    expect(alerted.body.noDriverAt).toBeTruthy();
  });

  it('withdraws offers when the driver goes offline or the seller cancels', async () => {
    await pool.query(`update orders set status = 'cancelled' where status = 'pending'`);
    await dispatch.tick();
    const order = await newOrder();
    await dispatch.tick();
    const [first, second] = await offeredTo(order.id, 'open');
    await http().put('/api/driver/online').set('Authorization', d[first].auth).send({ online: false }).expect(200);
    expect(await offeredTo(order.id, 'withdrawn')).toEqual([first]);
    await http().post(`/api/seller/orders/${order.id}/cancel`).set('Authorization', seller).send({}).expect(200);
    await dispatch.tick();
    expect(await offeredTo(order.id, 'withdrawn')).toContain(second);
    expect((await work(second)).offer).toBeNull();
    await http().put('/api/driver/online').set('Authorization', d[first].auth).send({ online: true }).expect(200);
  });

  it('gives each order to exactly one driver when everyone accepts at once, again and again', async () => {
    for (let i = 0; i < 6; i++) {
      await pool.query(`update orders set status = 'cancelled' where status in ('pending', 'assigned')`);
      await dispatch.tick();
      const order = await newOrder();
      await dispatch.tick();
      const names = await offeredTo(order.id, 'open');
      expect(names.length).toBeGreaterThan(1);
      const offers = await Promise.all(names.map(async (n) => ({ n, offer: (await work(n)).offer })));
      const results = await Promise.all(offers.map(({ n, offer }) => http().post(`/api/driver/offers/${offer.id}/accept`).set('Authorization', d[n].auth)));
      expect(results.filter((r) => r.status === 200)).toHaveLength(1);
      expect(results.filter((r) => r.status === 409)).toHaveLength(names.length - 1);
      const { rows } = await pool.query(`select count(*)::int as n from orders where id = $1 and status = 'assigned' and driver_id is not null`, [order.id]);
      expect(rows[0].n).toBe(1);
    }
  });

  it('lets only the super admin change how dispatch works', async () => {
    const res = await http().get('/api/admin/settings/dispatch').set('Authorization', admin).expect(200);
    expect(res.body).toEqual(DEFAULT_DISPATCH_SETTINGS);
    await http().put('/api/admin/settings/dispatch').set('Authorization', seller).send(res.body).expect(403);
    await http().put('/api/admin/settings/dispatch').set('Authorization', admin).send({ ...res.body, offerSeconds: 5 }).expect(400);
    const saved = await http().put('/api/admin/settings/dispatch').set('Authorization', admin).send({ ...res.body, offerSeconds: 45, driversPerRound: 2 }).expect(200);
    expect(saved.body).toMatchObject({ offerSeconds: 45, driversPerRound: 2 });
  });
});
