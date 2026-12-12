import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lyd, TowerView } from '@wasly/shared';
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
const north = (p: { lat: number; lng: number }, m: number) => ({ lat: p.lat + m / 111_000, lng: p.lng });

describeDb('control tower: alerts, assigning by hand and quick search (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  let dispatch: DispatchService;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  let admin: string;
  let dispatcher: string;
  let financeStaff: string;
  let seller: { auth: string; id: string };
  const d: Record<string, { auth: string; id: string }> = {};

  async function login(phone: string, appName: string) {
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

  async function driver(key: string, phone: string, at: { lat: number; lng: number }) {
    d[key] = await login(phone, 'driver');
    await pool.query(`update users set status = 'active', name = $2 where id = $1`, [d[key].id, key]);
    await signCurrentContract(pool, d[key].id);
    await pool.query(`update driver_profiles set vehicle_type = 'motorbike' where user_id = $1`, [d[key].id]);
    await http().put('/api/driver/online').set('Authorization', d[key].auth).send({ online: true }).expect(200);
    await http().post('/api/driver/location').set('Authorization', d[key].auth).send({ ...at, accuracy: 8 }).expect(204);
  }

  async function newOrder(recipientPhone = '0925551234', withPin = true) {
    const [address] = (await http().get('/api/seller/addresses').set('Authorization', seller.auth)).body;
    const res = await http()
      .post('/api/seller/orders')
      .set('Authorization', seller.auth)
      .send({
        pickup: { addressId: address.id },
        drop: withPin ? { point: site('Ben Ashour') } : { askRecipient: true },
        parcel: { size: 'shoebox' },
        vehicle: 'motorbike',
        paymentMethod: 'cash',
        feePayer: 'recipient',
        goodsAmount: lyd(100),
        recipient: { name: 'Sara Tower', phone: recipientPhone },
      })
      .expect(201);
    return res.body as { id: string; code: string };
  }

  const tower = async (auth = dispatcher) => (await http().get('/api/admin/tower').set('Authorization', auth).expect(200)).body as TowerView;
  const work = async (key: string) => (await http().get('/api/driver/work').set('Authorization', d[key].auth).expect(200)).body;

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
    await http().post('/api/admin/staff').set('Authorization', admin).send({ phone: '0910000001', role: 'dispatcher', name: 'Disp' }).expect(201);
    await http().post('/api/admin/staff').set('Authorization', admin).send({ phone: '0910000002', role: 'finance', name: 'Fin' }).expect(201);
    dispatcher = (await login('0910000001', 'admin')).auth;
    financeStaff = (await login('0910000002', 'admin')).auth;
    seller = await login('0921111111', 'seller');
    await pool.query(`update users set name = 'Huda' where id = $1`, [seller.id]);
    await http().post('/api/seller/addresses').set('Authorization', seller.auth).send({ label: 'Shop', ...site('Dahra') }).expect(201);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  it('is for the dispatch team only', async () => {
    await http().get('/api/admin/tower').expect(401);
    await http().get('/api/admin/tower').set('Authorization', financeStaff).expect(403);
    await http().get('/api/admin/tower').set('Authorization', seller.auth).expect(403);
    const view = await tower();
    expect(view.kpis).toMatchObject({ active: 0, onlineDrivers: 0 });
  });

  it('shows orders on the board, drivers on the map, and flags orders with no driver', async () => {
    const dahra = site('Dahra');
    await driver('A', '0930000001', north(dahra, 400));
    const order = await newOrder();
    let view = await tower();
    expect(view.orders.find((o) => o.id === order.id)).toMatchObject({ stage: 'searching', status: 'pending', seller: { name: 'Huda' } });
    expect(view.drivers.find((x) => x.id === d.A.id)).toMatchObject({ online: true, orderId: null });
    expect(view.kpis).toMatchObject({ active: 1, searching: 1, onlineDrivers: 1, freeDrivers: 1 });
    expect(view.alerts).toEqual([]);

    // Nobody accepts for a while: the order is flagged.
    await pool.query(`update orders set no_driver_at = now(), dispatch_round = 3 where id = $1`, [order.id]);
    view = await tower();
    expect(view.alerts[0]).toMatchObject({ kind: 'no_driver', severity: 'urgent', orderId: order.id });
  });

  it('lets the dispatcher give an order to a driver and move it to another before pickup', async () => {
    const dahra = site('Dahra');
    await driver('B', '0930000002', north(dahra, 900));
    const order = (await tower()).orders[0];
    expect(await dispatch.tick()).toBeGreaterThan(0); // offers are out
    const offered = (await work('A')).offer ?? (await work('B')).offer;
    expect(offered?.orderId).toBe(order.id);

    await http().post(`/api/admin/orders/${order.id}/assign`).set('Authorization', financeStaff).send({ driverId: d.A.id }).expect(403);
    await http().post(`/api/admin/orders/${order.id}/assign`).set('Authorization', dispatcher).send({ driverId: seller.id }).expect(403);
    const res = await http().post(`/api/admin/orders/${order.id}/assign`).set('Authorization', dispatcher).send({ driverId: d.A.id }).expect(201);
    expect(res.body).toMatchObject({ status: 'assigned', driverId: d.A.id });
    // Open offers are withdrawn; the driver sees the job.
    const { rows: open } = await pool.query(`select 1 from order_offers where order_id = $1 and status = 'open'`, [order.id]);
    expect(open).toHaveLength(0);
    expect((await work('A')).job).toMatchObject({ orderId: order.id, status: 'assigned' });
    let view = await tower();
    expect(view.alerts).toEqual([]);
    expect(view.orders[0]).toMatchObject({ stage: 'to_pickup', driverId: d.A.id });
    expect(view.drivers.find((x) => x.id === d.A.id)?.orderId).toBe(order.id);

    // Moving it: same driver again is refused; a driver on another order is refused.
    expect((await http().post(`/api/admin/orders/${order.id}/assign`).set('Authorization', dispatcher).send({ driverId: d.A.id }).expect(409)).body.error).toBe('already_assigned');
    const other = await newOrder('0925550000');
    await http().post(`/api/admin/orders/${other.id}/assign`).set('Authorization', dispatcher).send({ driverId: d.B.id }).expect(201);
    expect((await http().post(`/api/admin/orders/${order.id}/assign`).set('Authorization', dispatcher).send({ driverId: d.B.id }).expect(409)).body.error).toBe('driver_has_order');

    // Take the second order off B, then give the first to B.
    expect((await http().post(`/api/admin/orders/${other.id}/unassign`).set('Authorization', dispatcher).expect(201)).body.status).toBe('pending');
    await http().post(`/api/admin/orders/${order.id}/assign`).set('Authorization', dispatcher).send({ driverId: d.B.id }).expect(201);
    expect((await work('A')).job).toBeNull();
    expect((await work('B')).job?.orderId).toBe(order.id);
    const { rows: events } = await pool.query(`select type, data->>'by' as by from order_events where order_id = $1 order by at, type`, [order.id]);
    expect(events.filter((e) => e.by === 'office').map((e) => e.type)).toEqual(['assigned', 'released', 'assigned']);
    const { rows: audit } = await pool.query(`select action from audit_log where target_id = $1 and action like 'order.%assign'`, [order.id]);
    expect(audit).toHaveLength(2);

    // Once picked up, it can't be moved.
    await pool.query(`update orders set status = 'picked_up', picked_up_at = now() where id = $1`, [order.id]);
    expect((await http().post(`/api/admin/orders/${order.id}/unassign`).set('Authorization', dispatcher).expect(409)).body.error).toBe('wrong_step');
    view = await tower();
    expect(view.orders.find((o) => o.id === order.id)?.stage).toBe('to_drop');
  });

  it('flags a driver who stops moving, a long wait at the door, a missing pin and late cash', async () => {
    const order = (await tower()).orders.find((o) => o.stage === 'to_drop')!;
    // Picked up 20 minutes ago and no location since.
    await pool.query(`update orders set picked_up_at = now() - interval '20 minutes' where id = $1`, [order.id]);
    await pool.query(`update driver_profiles set last_location_at = now() - interval '20 minutes' where user_id = $1`, [d.B.id]);
    let view = await tower();
    expect(view.alerts.find((a) => a.orderId === order.id)).toMatchObject({ kind: 'stalled', severity: 'soon', driverId: d.B.id });

    // At the door for 16 minutes: the recipient isn't answering.
    await pool.query(`update orders set arrived_drop_at = now() - interval '16 minutes' where id = $1`, [order.id]);
    view = await tower();
    expect(view.alerts.filter((a) => a.orderId === order.id).map((a) => a.kind)).toEqual(['drop_wait']);

    const noPin = await newOrder('0925559999', false);
    await pool.query(`update orders set created_at = now() - interval '40 minutes' where id = $1`, [noPin.id]);
    await pool.query(`update driver_profiles set cash_owed = $2, cash_owed_since = now() - interval '3 days' where user_id = $1`, [d.A.id, lyd(200)]);
    view = await tower();
    expect(view.alerts.find((a) => a.orderId === noPin.id)?.kind).toBe('pin_wait');
    expect(view.alerts.find((a) => a.driverId === d.A.id && !a.orderId)).toMatchObject({ kind: 'driver_late', severity: 'soon' });
    expect(view.drivers.find((x) => x.id === d.A.id)?.blocked).toBe('late');
    expect(view.kpis.cashWithDrivers).toBe(lyd(200));

    // The super admin can change when these show.
    const s = (await http().get('/api/admin/settings/dispatch').set('Authorization', admin).expect(200)).body;
    expect(s.stalledMinutes).toBe(15);
    await http().put('/api/admin/settings/dispatch').set('Authorization', admin).send({ ...s, dropWaitMinutes: 30, pinWaitMinutes: 60 }).expect(200);
    view = await tower();
    expect(view.alerts.some((a) => a.kind === 'drop_wait' || a.kind === 'pin_wait')).toBe(false);
  });

  it('finds orders, sellers and drivers by code, phone or name', async () => {
    const order = (await tower()).orders[0];
    const search = async (q: string, auth = dispatcher) => (await http().get('/api/admin/search').query({ q }).set('Authorization', auth).expect(200)).body;
    expect((await search(order.code)).orders.map((o: { id: string }) => o.id)).toEqual([order.id]);
    expect((await search(order.code.replace('WS-', ''))).orders[0].id).toBe(order.id);
    expect((await search('0925551234')).orders.length).toBeGreaterThan(0);
    expect((await search('Sara Tow')).orders.length).toBeGreaterThan(0);
    expect((await search('0921111111')).sellers[0]).toMatchObject({ id: seller.id, name: 'Huda' });
    expect((await search('huda')).sellers[0].id).toBe(seller.id);
    const part = await search('30000002');
    expect(part.drivers.map((x: { id: string }) => x.id)).toEqual([d.B.id]);
    expect((await search('nobody-here')).orders).toEqual([]);
    expect((await search('Fin', financeStaff)).drivers).toEqual([]);
    await http().get('/api/admin/search').query({ q: 'x' }).set('Authorization', seller.auth).expect(403);
    await http().get('/api/admin/search').set('Authorization', dispatcher).expect(400);
  });
});
