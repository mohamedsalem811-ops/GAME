import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { DEFAULT_FEATURE_SETTINGS, lyd } from '@wasly/shared';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DEV_SMS_LOG_KEY } from '../src/sms/sms-sender';
import { TRIPOLI_SITES } from '../src/pricing/tripoli-draft';
import { DispatchService } from '../src/dispatch/dispatch.service';
import { WindowsService } from '../src/orders/windows.service';
import { signCurrentContract } from './contract-helper';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const site = (nameEn: string) => {
  const s = TRIPOLI_SITES.find((x) => x.nameEn === nameEn)!;
  return { lat: s.lat, lng: s.lng };
};

describeDb('delivery windows: hold, release, change until assigned, late alert (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  let dispatch: DispatchService;
  let windows: WindowsService;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  type Who = { auth: string; id: string };
  let admin: Who;
  let shop: Who;
  let other: Who;
  let driver: Who;
  let addressId: string;
  let otherAddressId: string;
  let jpeg: Buffer;
  const CUSTOMER = '0925560001';

  async function login(phone: string, appName: string): Promise<Who> {
    const e164 = `+218${phone.slice(1)}`;
    await kv.del(`otp:cooldown:${e164}`);
    await http().post('/api/auth/otp/request').send({ phone, app: appName }).expect(200);
    const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
    const code = entries.reverse().find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
    const res = await http().post('/api/auth/otp/verify').send({ phone, app: appName, code }).expect(200);
    if (appName === 'seller') await http().post('/api/me/terms').set('Authorization', `Bearer ${res.body.accessToken}`).send({ version: 1 }).expect(200);
    return { auth: `Bearer ${res.body.accessToken}`, id: res.body.user.id as string };
  }
  const step = (path: string, body: object = {}) => http().post(`/api/driver/job/${path}`).set('Authorization', driver.auth).send(body);
  async function photo(kind: string) {
    const res = await http().post('/api/photos').set('Authorization', driver.auth).field('kind', kind).attach('photo', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' }).expect(201);
    return res.body.id as string;
  }
  /** An order whose customer drops the pin (or is sent to their saved place). */
  const order = (extra: object = {}, drop: object = { askRecipient: true }, who: Who = shop, phone = CUSTOMER, addr = addressId) =>
    http()
      .post('/api/seller/orders')
      .set('Authorization', who.auth)
      .send({
        ...extra,
        pickup: { addressId: addr },
        drop,
        parcel: { size: 'shoebox', pieces: 1 },
        vehicle: 'motorbike',
        paymentMethod: 'prepaid',
        feePayer: 'seller',
        goodsAmount: 0,
        recipient: { name: 'Sara', phone },
      });
  const tokenOf = async (id: string) => (await pool.query(`select location_token from orders where id = $1`, [id])).rows[0].location_token as string;
  async function switchOn(on: boolean) {
    await http()
      .put('/api/admin/settings/features')
      .set('Authorization', admin.auth)
      .send({ ...DEFAULT_FEATURE_SETTINGS, switches: { ...DEFAULT_FEATURE_SETTINGS.switches, deliveryWindows: { mode: on ? 'everyone' : 'off', chosen: [] } } })
      .expect(200);
  }
  const lastSms = async (phone: string) => {
    const e164 = `+218${phone.slice(1)}`;
    return (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e)).find((e: { phone: string }) => e.phone === e164)?.message as string | undefined;
  };

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });
    await pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL, REDIS_URL: 'redis://unused:6379', JWT_ACCESS_SECRET: 'a'.repeat(32), SUPER_ADMIN_PHONE: '0910000000', FILES_DIR: filesDir });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config, kv)] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    await pool.query(`insert into app_settings (key, value) values ('dispatch', '{"stopMaxMeters":0}')`);
    dispatch = app.get(DispatchService);
    windows = app.get(WindowsService);
    jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#808080' } }).jpeg().toBuffer();
    admin = await login('0910000000', 'admin');
    await http().post('/api/admin/zones/load-draft').set('Authorization', admin.auth).expect(201);
    shop = await login('0921700001', 'seller');
    addressId = (await http().post('/api/seller/addresses').set('Authorization', shop.auth).send({ label: 'Shop', ...site('Dahra') }).expect(201)).body.id;
    other = await login('0921700002', 'seller');
    otherAddressId = (await http().post('/api/seller/addresses').set('Authorization', other.auth).send({ label: 'Other', ...site('Dahra') }).expect(201)).body.id;
    driver = await login('0911700001', 'driver');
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

  const pinned = { point: site('Ben Ashour') };
  const trackOf = async (id: string) => (await pool.query(`select track_token from orders where id = $1`, [id])).rows[0].track_token as string;
  const offerFor = async () => (await http().get('/api/driver/work').set('Authorization', driver.auth).expect(200)).body.offer;
  const clearBoard = () => pool.query(`update orders set status = 'cancelled' where status in ('pending', 'awaiting_location')`);

  it('offers nothing and refuses a window while the switch is off', async () => {
    expect((await http().get('/api/seller/windows').set('Authorization', shop.auth).expect(200)).body).toEqual({ options: [], slots: [] });
    const r = await order({ window: { kind: 'asr' } }, pinned).expect(403);
    expect(r.body.error).toBe('feature_off');
    const o = (await order().expect(201)).body;
    const page = (await http().get(`/api/public/locate/${await tokenOf(o.id)}`).expect(200)).body;
    expect(page.windows).toBeNull();
    await clearBoard();
  });

  it('holds a slot order until the lead time before it, then offers it with the window', async () => {
    await switchOn(true);
    const choices = (await http().get(`/api/seller/windows?addressId=${addressId}`).set('Authorization', shop.auth).expect(200)).body;
    expect(choices.options.map((o: { kind: string }) => o.kind)).toEqual(['soon', 'asr', 'maghrib']);
    const slot = choices.slots[0];
    // A slot that is not on offer is refused.
    await order({ window: { kind: 'slot', start: '2020-01-01T10:00:00Z' } }, pinned).expect(422);
    const o = (await order({ window: { kind: 'slot', start: slot.start } }, pinned).expect(201)).body;
    expect(o.window).toMatchObject({ kind: 'slot', start: slot.start, by: 'shop' });
    const lead = 25 * 60_000;
    expect(new Date(o.readyFrom).getTime()).toBe(new Date(slot.start).getTime() - lead);
    expect(await dispatch.tick()).toBe(0);
    // Exactly at the lead time (not 10 minutes earlier, as a shop-opening hold): it goes out.
    await pool.query(`update orders set ready_from = now() + interval '5 minutes', window_start = now() + interval '30 minutes', window_end = now() + interval '90 minutes' where id = $1`, [o.id]);
    expect(await dispatch.tick()).toBe(0);
    await pool.query(`update orders set ready_from = now() - interval '1 second' where id = $1`, [o.id]);
    expect(await dispatch.tick()).toBe(1);
    const offer = await offerFor();
    expect(offer.orderId).toBe(o.id);
    expect(offer.window).toMatchObject({ kind: 'slot' });
    const events = (await pool.query(`select type from order_events where order_id = $1 order by at`, [o.id])).rows.map((r) => r.type);
    expect(events).toEqual(['created', 'window', 'released_hold']);

    // Accepted: the customer can no longer change it.
    await http().post(`/api/driver/offers/${offer.id}/accept`).set('Authorization', driver.auth).expect(200);
    const late = await http().post(`/api/public/track/${await trackOf(o.id)}/window`).send({ kind: 'now' }).expect(409);
    expect(late.body.error).toBe('window_locked');

    // About to miss the window: the tower says so before it happens, then urgently.
    await pool.query(`update orders set window_end = now() + interval '20 minutes' where id = $1`, [o.id]);
    let tower = (await http().get('/api/admin/tower').set('Authorization', admin.auth).expect(200)).body;
    expect(tower.alerts.find((a: { kind: string; orderId: string }) => a.kind === 'window_late' && a.orderId === o.id)).toMatchObject({ severity: 'soon' });
    await pool.query(`update orders set window_end = now() - interval '1 minute' where id = $1`, [o.id]);
    tower = (await http().get('/api/admin/tower').set('Authorization', admin.auth).expect(200)).body;
    expect(tower.alerts.find((a: { kind: string; orderId: string }) => a.kind === 'window_late' && a.orderId === o.id)).toMatchObject({ severity: 'urgent' });
    await pool.query(`update orders set status = 'cancelled', driver_id = null where id = $1`, [o.id]);
  });

  it('lets the customer choose on the pin page and change it on the tracking page until a driver has it', async () => {
    const o = (await order().expect(201)).body;
    const token = await tokenOf(o.id);
    const page = (await http().get(`/api/public/locate/${token}`).expect(200)).body;
    expect(page.windows.options.find((w: { kind: string }) => w.kind === 'maghrib')).toBeTruthy();
    // A refused pin (outside the zones) leaves the window alone.
    await http().post(`/api/public/locate/${token}`).send({ lat: 0, lng: 0, window: { kind: 'maghrib' } }).expect(422);
    expect((await pool.query(`select window_kind from orders where id = $1`, [o.id])).rows[0].window_kind).toBeNull();
    // The pin with "after maghrib": held for later, not sent now.
    await http().post(`/api/public/locate/${token}`).send({ ...site('Ben Ashour'), window: { kind: 'maghrib' } }).expect(200);
    let row = (await pool.query(`select status, window_kind, window_by, ready_from, window_start from orders where id = $1`, [o.id])).rows[0];
    expect(row).toMatchObject({ status: 'pending', window_kind: 'maghrib', window_by: 'customer' });
    expect(new Date(row.ready_from).getTime()).toBe(new Date(row.window_start).getTime() - 25 * 60_000);
    expect(await dispatch.tick()).toBe(0);
    // Changed to "now" from the tracking page: off it goes.
    const track = await trackOf(o.id);
    expect((await http().get(`/api/public/track/${track}`).expect(200)).body.window).toMatchObject({ kind: 'maghrib' });
    expect((await http().post(`/api/public/track/${track}/window`).send({ kind: 'now' }).expect(200)).body.window).toBeNull();
    row = (await pool.query(`select window_kind, ready_from from orders where id = $1`, [o.id])).rows[0];
    expect(row).toMatchObject({ window_kind: null, ready_from: null });
    expect(await dispatch.tick()).toBe(1);
    // Moved to later while a driver has the offer open: the offer is taken back.
    const open = await offerFor();
    expect(open.orderId).toBe(o.id);
    await http().post(`/api/public/track/${track}/window`).send({ kind: 'maghrib' }).expect(200);
    await http().post(`/api/driver/offers/${open.id}/accept`).set('Authorization', driver.auth).expect(409);
    await clearBoard();
  });

  it('a window on an area order counts as "ready"', async () => {
    // The shop sets it (the customer said when on the phone): no confirm wait.
    await pool.query(`update app_settings set value = value || '{"confirmAreaOrders":true}' where key = 'dispatch'`);
    const zoneId = (await pool.query(`select id from zones where name_en = 'Ben Ashour' limit 1`)).rows[0]?.id;
    if (zoneId) {
      const byShop = (await order({ window: { kind: 'maghrib' } }, { zoneId }).expect(201)).body;
      expect(byShop.status).toBe('pending');
      // Without one, the customer confirms; choosing a window on the link confirms too.
      const plain = (await order({}, { zoneId }).expect(201)).body;
      expect(plain.status).toBe('awaiting_location');
      await http().post(`/api/public/locate/${await tokenOf(plain.id)}/confirm`).send({ window: { kind: 'asr' } }).expect(200);
      expect((await pool.query(`select status, window_kind from orders where id = $1`, [plain.id])).rows[0]).toMatchObject({ status: 'pending', window_kind: 'asr' });
    }
    expect(zoneId).toBeTruthy();
  });

  it('works out Tripoli prayer times with the offset', () => {
    const p = windows.prayers(new Date('2026-12-21T09:00:00+02:00'), 0, 0);
    const clock = (d: Date) => d.toLocaleTimeString('en-GB', { timeZone: 'Africa/Tripoli', hour: '2-digit', minute: '2-digit' });
    expect([clock(p.asr), clock(p.maghrib), clock(p.isha)]).toEqual(['15:47', '18:05', '19:31']);
    expect(clock(windows.prayers(new Date('2026-12-21T09:00:00+02:00'), 0, 5).asr)).toBe('15:52');
  });
});
