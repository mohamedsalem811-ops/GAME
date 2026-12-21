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
import { PlacesService } from '../src/orders/places.service';
import { signCurrentContract } from './contract-helper';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const site = (nameEn: string) => {
  const s = TRIPOLI_SITES.find((x) => x.nameEn === nameEn)!;
  return { lat: s.lat, lng: s.lng };
};

describeDb('saved places: consent, the key, the limit, known shops and the clean-up (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  let dispatch: DispatchService;
  let places: PlacesService;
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
  const CUSTOMER = '0925550001';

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
  const order = (who: Who = shop, phone = CUSTOMER, addr = addressId) =>
    http()
      .post('/api/seller/orders')
      .set('Authorization', who.auth)
      .send({
        pickup: { addressId: addr },
        drop: { askRecipient: true },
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
      .send({ ...DEFAULT_FEATURE_SETTINGS, switches: { ...DEFAULT_FEATURE_SETTINGS.switches, savedPlaces: { mode: on ? 'everyone' : 'off', chosen: [] } } })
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
    places = app.get(PlacesService);
    jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#808080' } }).jpeg().toBuffer();
    admin = await login('0910000000', 'admin');
    await http().post('/api/admin/zones/load-draft').set('Authorization', admin.auth).expect(201);
    shop = await login('0921600001', 'seller');
    addressId = (await http().post('/api/seller/addresses').set('Authorization', shop.auth).send({ label: 'Shop', ...site('Dahra') }).expect(201)).body.id;
    other = await login('0921600002', 'seller');
    otherAddressId = (await http().post('/api/seller/addresses').set('Authorization', other.auth).send({ label: 'Other', ...site('Dahra') }).expect(201)).body.id;
    driver = await login('0911600001', 'driver');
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

  it('saves nothing while the switch is off, without the tick, or on a link without Wasly\'s key', async () => {
    const o = (await order().expect(201)).body;
    const token = await tokenOf(o.id);
    const k = places.key(token);
    // Off: no buttons, no tick, and saving is refused.
    const page = (await http().get(`/api/public/locate/${token}?k=${k}`).expect(200)).body;
    expect(page).toMatchObject({ places: [], canSave: false });
    await http().post(`/api/public/locate/${token}`).send({ ...site('Ben Ashour'), k, save: { name: 'البيت' } }).expect(403);

    await switchOn(true);
    // The shop's own link (no key): no tick offered, and saving is refused.
    expect((await http().get(`/api/public/locate/${token}`).expect(200)).body.canSave).toBe(false);
    await http().post(`/api/public/locate/${token}`).send({ ...site('Ben Ashour'), k: 'wrong-key-000000', save: { name: 'البيت' } }).expect(403);
    // Wasly's link, no tick: the pin goes in, nothing is kept.
    expect((await http().get(`/api/public/locate/${token}?k=${k}`).expect(200)).body.canSave).toBe(true);
    await http().post(`/api/public/locate/${token}`).send({ ...site('Ben Ashour'), k }).expect(200);
    expect((await pool.query(`select count(*)::int as n from saved_places`)).rows[0].n).toBe(0);
  });

  it('keeps up to three places a phone; a fourth is refused, a known name moves', async () => {
    const phone = '0925550009';
    const names = ['البيت', 'الشغل', 'عند الأهل', 'المزرعة'];
    for (const [i, name] of names.entries()) {
      const o = (await order(shop, phone).expect(201)).body;
      const token = await tokenOf(o.id);
      const r = await http().post(`/api/public/locate/${token}`).send({ ...site('Ben Ashour'), k: places.key(token), save: { name } });
      if (i < 3) expect(r.status, JSON.stringify(r.body)).toBe(200);
      else expect(r.body.error).toBe('places_limit');
    }
    const o = (await order(shop, phone).expect(201)).body;
    const token = await tokenOf(o.id);
    await http().post(`/api/public/locate/${token}`).send({ ...site('Andalus'), k: places.key(token), save: { name: 'البيت' } }).expect(200);
    const rows = (await pool.query(`select name, lat from saved_places where phone = $1 order by name`, [`+218${phone.slice(1)}`])).rows;
    expect(rows).toHaveLength(3);
    expect(rows.find((r) => r.name === 'البيت').lat).toBeCloseTo(site('Andalus').lat, 5);
  });

  it('never gives a shop the point; a new shop can\'t skip the customer\'s tap; a known shop sends straight there', async () => {
    // The customer saves "home" on Wasly's link.
    const first = (await order().expect(201)).body;
    const t1 = await tokenOf(first.id);
    await http().post(`/api/public/locate/${t1}`).send({ ...site('Ben Ashour'), k: places.key(t1), save: { name: 'البيت' } }).expect(200);
    // The shop that typed the phone sees the area only.
    const check = (await http().get(`/api/seller/recipient-check?phone=${CUSTOMER}`).set('Authorization', other.auth).expect(200)).body;
    expect(check.place).toMatchObject({ verified: false, count: 1 });
    expect(JSON.stringify(check)).not.toMatch(/lat|lng/);
    // Neither shop has delivered to this phone yet: the order waits for the customer.
    const fresh = (await order(other, CUSTOMER, otherAddressId).expect(201)).body;
    expect(fresh.status).toBe('awaiting_location');
    // The customer taps "home" on Wasly's link: the shop still sees only the area.
    const tf = await tokenOf(fresh.id);
    const choices = (await http().get(`/api/public/locate/${tf}?k=${places.key(tf)}`).expect(200)).body.places;
    expect(choices).toEqual([expect.objectContaining({ name: 'البيت', verified: false })]);
    expect(JSON.stringify(choices)).not.toMatch(/lat|lng/);
    await http().post(`/api/public/locate/${tf}/place`).send({ placeId: choices[0].id, k: 'nope-nope-nope-00' }).expect(403);
    await http().post(`/api/public/locate/${tf}/place`).send({ placeId: choices[0].id, k: places.key(tf) }).expect(200);
    const seen = (await http().get(`/api/seller/orders/${fresh.id}`).set('Authorization', other.auth).expect(200)).body;
    expect(seen.status).toBe('pending');
    expect(seen.drop).toMatchObject({ lat: null, lng: null, details: null });
    // The shop's saved-customers list never carries the point either.
    const customers = (await http().get('/api/seller/customers').set('Authorization', other.auth).expect(200)).body;
    expect(customers.find((c: { phone: string }) => c.phone === `+218${CUSTOMER.slice(1)}` || c.phone === CUSTOMER)?.point ?? null).toBeNull();

    // Deliver it at the door: "other" now knows the phone, and the place is verified.
    await pool.query(`update orders set status = 'cancelled' where id <> $1 and status in ('pending', 'awaiting_location')`, [fresh.id]);
    await dispatch.tick();
    const offer = (await http().get('/api/driver/work').set('Authorization', driver.auth).expect(200)).body.offer;
    expect(offer.orderId).toBe(fresh.id);
    await http().post(`/api/driver/offers/${offer.id}/accept`).set('Authorization', driver.auth).expect(200);
    await step('arrived').expect(200);
    await step('picked-up', { photoIds: [await photo('pickup')] }).expect(200);
    await http().post('/api/driver/location').set('Authorization', driver.auth).send({ ...site('Ben Ashour'), accuracy: 8 }).expect(204);
    await step('arrived').expect(200);
    const done = await step('delivered', { photoIds: [await photo('delivery')] });
    expect(done.status, JSON.stringify(done.body)).toBe(200);
    expect((await pool.query(`select verified_at from saved_places where id = $1`, [choices[0].id])).rows[0].verified_at).not.toBeNull();
    expect(done.body.canTip).toBe(true);
    // A tip for the next driver: once per order, only by the driver who delivered it.
    await http().post(`/api/driver/orders/${fresh.id}/door-tip`).set('Authorization', driver.auth).send({ text: 'البوابة الزرقاء، كلم قبل' }).expect(200);
    await http().post(`/api/driver/orders/${fresh.id}/door-tip`).set('Authorization', driver.auth).send({ text: 'مرة ثانية' }).expect(409);
    await http().post('/api/driver/location').set('Authorization', driver.auth).send({ ...site('Dahra'), accuracy: 8 }).expect(204);

    // Next time, the known shop's order goes straight out, and the text has the "change it" link.
    const straight = (await order(other, CUSTOMER, otherAddressId).expect(201)).body;
    expect(straight.status).toBe('pending');
    expect(straight.drop).toMatchObject({ lat: null, lng: null });
    const ts = await tokenOf(straight.id);
    expect(await lastSms(CUSTOMER)).toContain(`/p/${ts}?k=${places.key(ts)}`);
    expect((await pool.query(`select drop_place_id, drop_lat from orders where id = $1`, [straight.id])).rows[0]).toMatchObject({ drop_place_id: choices[0].id });
    // The next driver to the door sees it verified, with the tip; the shop never sees the tip.
    await dispatch.tick();
    const next = (await http().get('/api/driver/work').set('Authorization', driver.auth).expect(200)).body.offer;
    expect(next.orderId).toBe(straight.id);
    const job = (await http().post(`/api/driver/offers/${next.id}/accept`).set('Authorization', driver.auth).expect(200)).body;
    expect(job.drop.door).toMatchObject({ name: 'البيت', verified: true, tips: [expect.objectContaining({ text: 'البوابة الزرقاء، كلم قبل' })] });
    expect(job.drop.lat).toBeCloseTo(site('Ben Ashour').lat, 5);
    const shopView = JSON.stringify((await http().get(`/api/seller/orders/${straight.id}`).set('Authorization', other.auth).expect(200)).body);
    expect(shopView).not.toContain('البوابة الزرقاء');
    // The first shop has never delivered to the phone: still the customer's tap.
    expect((await order().expect(201)).body.status).toBe('awaiting_location');
  });

  it('deletes places nobody used for the set months, with their tips', async () => {
    const [p] = (await pool.query(`select id from saved_places where phone = $1 limit 1`, [`+218${CUSTOMER.slice(1)}`])).rows;
    await pool.query(`insert into door_tips (place_id, text) values ($1, 'البوابة الزرقاء')`, [p.id]);
    await pool.query(`update saved_places set last_used_at = now() - interval '13 months' where id = $1`, [p.id]);
    expect(await places.cleanup()).toBe(1);
    expect((await pool.query(`select count(*)::int as n from door_tips`)).rows[0].n).toBe(0);
    // An order that used it keeps its point for the driver.
    expect((await pool.query(`select count(*)::int as n from orders where drop_place_id is null and drop_lat is not null`)).rows[0].n).toBeGreaterThan(0);
  });

  it('"مواقعي": the customer opens their places by SMS code or Wasly\'s link, edits them, and "delete everything" leaves nothing', async () => {
    const e164 = `+218${CUSTOMER.slice(1)}`;
    const o = (await order().expect(201)).body;
    const token = await tokenOf(o.id);
    await http().post(`/api/public/locate/${token}`).send({ ...site('Ben Ashour'), k: places.key(token), save: { name: 'البيت' } }).expect(200);
    const [p] = (await pool.query(`select id from saved_places where phone = $1`, [e164])).rows;
    await pool.query(`update saved_places set verified_at = now() where id = $1`, [p.id]);
    const [tip] = (await pool.query(`insert into door_tips (place_id, text) values ($1, 'الباب الأزرق') returning id`, [p.id])).rows;

    // No session, a made-up one, a wrong code, or a link without the key: nothing.
    await http().get('/api/public/places').expect(401);
    await http().get('/api/public/places').set('x-places-session', 'x'.repeat(32)).expect(401);
    await http().post('/api/public/places/session').send({ token, k: 'wrong-key-000000' }).expect(403);
    await http().post('/api/public/places/code').send({ phone: CUSTOMER }).expect(200);
    const code = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e)).find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
    const wrong = code === '000000' ? '111111' : '000000';
    await http().post('/api/public/places/session').send({ phone: CUSTOMER, code: wrong }).expect(401);
    // An app login code does not open the places page, and the other way round.
    await http().post('/api/auth/otp/verify').send({ phone: CUSTOMER, app: 'seller', code }).expect(401);
    const s = (await http().post('/api/public/places/session').send({ phone: CUSTOMER, code }).expect(200)).body.session as string;

    const list = (await http().get('/api/public/places').set('x-places-session', s).expect(200)).body;
    expect(list).toEqual([expect.objectContaining({ id: p.id, name: 'البيت', verified: true, tips: [expect.objectContaining({ text: 'الباب الأزرق' })] })]);
    // Rename; move (no longer verified, area from the map); delete the tip.
    await http().patch(`/api/public/places/${p.id}`).set('x-places-session', s).send({ name: 'الشغل', details: 'الدور الثاني' }).expect(200);
    const moved = (await http().patch(`/api/public/places/${p.id}`).set('x-places-session', s).send(site('Andalus')).expect(200)).body;
    expect(moved).toMatchObject({ name: 'الشغل', details: 'الدور الثاني', verified: false });
    expect(moved.lat).toBeCloseTo(site('Andalus').lat, 5);
    await http().patch(`/api/public/places/${p.id}`).set('x-places-session', s).send({ lat: 0, lng: 0 }).expect(422);
    await http().delete(`/api/public/places/${p.id}/tips/${tip.id}`).set('x-places-session', s).expect(200);
    expect((await pool.query(`select count(*)::int as n from door_tips where place_id = $1`, [p.id])).rows[0].n).toBe(0);
    // Someone else's session can't touch this place.
    const o2 = (await order(shop, '0925550009').expect(201)).body;
    const t2 = await tokenOf(o2.id);
    const s2 = (await http().post('/api/public/places/session').send({ token: t2, k: places.key(t2) }).expect(200)).body.session as string;
    await http().delete(`/api/public/places/${p.id}`).set('x-places-session', s2).expect(404);

    // From Wasly's own link, then delete everything: no places, no tips, no list of shops; the session ends.
    const s3 = (await http().post('/api/public/places/session').send({ token, k: places.key(token) }).expect(200)).body.session as string;
    expect((await pool.query(`select count(*)::int as n from phone_shops where phone = $1`, [e164])).rows[0].n).toBeGreaterThan(0);
    await http().delete('/api/public/places').set('x-places-session', s3).expect(200);
    for (const table of ['saved_places', 'phone_shops']) {
      expect((await pool.query(`select count(*)::int as n from ${table} where phone = $1`, [e164])).rows[0].n).toBe(0);
    }
    expect((await pool.query(`select count(*)::int as n from door_tips where place_id = $1`, [p.id])).rows[0].n).toBe(0);
    await http().get('/api/public/places').set('x-places-session', s3).expect(401);
  });
});
