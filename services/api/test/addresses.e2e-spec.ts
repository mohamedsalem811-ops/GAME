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
import { TRIPOLI_SITES } from '../src/pricing/tripoli-draft';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DEV_SMS_LOG_KEY } from '../src/sms/sms-sender';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const site = (nameEn: string) => {
  const s = TRIPOLI_SITES.find((x) => x.nameEn === nameEn)!;
  return { lat: s.lat, lng: s.lng };
};

describeDb('shop addresses: up to three, delete rules, copies on orders (e2e)', () => {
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

  const switchOn = (ids: string[]) =>
    http()
      .put('/api/admin/settings/features')
      .set('Authorization', admin.auth)
      .send({ ...DEFAULT_FEATURE_SETTINGS, switches: { ...DEFAULT_FEATURE_SETTINGS.switches, shopAddresses: { mode: 'chosen', chosen: ids } } })
      .expect(200);
  const add = (who: Who, label: string, place: string, extra: Record<string, unknown> = {}) =>
    http().post('/api/seller/addresses').set('Authorization', who.auth).send({ label, ...site(place), ...extra });
  const order = (who: Who, addressId: string) =>
    http()
      .post('/api/seller/orders')
      .set('Authorization', who.auth)
      .send({ pickup: { addressId }, drop: { point: site('Ben Ashour') }, parcel: { size: 'shoebox' }, vehicle: 'motorbike', paymentMethod: 'cash', feePayer: 'seller', goodsAmount: lyd(20), recipient: { name: 'Sara', phone: '0925551234' } })
      .expect(201);

  it('keeps the old rules while the switch is off', async () => {
    const shop = await login('0921200001', 'seller');
    for (const [i, place] of ['Dahra', 'Ben Ashour', 'Dahra', 'Ben Ashour'].entries()) await add(shop, `Place ${i}`, place).expect(201);
    const list = (await http().get('/api/seller/addresses').set('Authorization', shop.auth).expect(200)).body;
    expect(list).toHaveLength(4);
    for (const a of list.slice(1)) await http().delete(`/api/seller/addresses/${a.id}`).set('Authorization', shop.auth).expect(204);
    await http().delete(`/api/seller/addresses/${list[0].id}`).set('Authorization', shop.auth).expect(204);
  });

  it('allows three, never deletes the last or one in use, and orders keep their copy', async () => {
    const shop = await login('0921200002', 'seller');
    await switchOn([shop.id]);
    const jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#808080' } }).jpeg().toBuffer();
    const photo = (await http().post('/api/photos').set('Authorization', shop.auth).field('kind', 'storefront').attach('photo', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' }).expect(201)).body;

    const main = (
      await add(shop, 'المحل', 'Dahra', {
        building: 'عمارة 4',
        note: 'الباب الأزرق جنب الصيدلية',
        phone: '0911234567',
        hours: [{ day: 6, open: '09:00', close: '22:00' }],
        handling: ['fragile'],
        storefrontPhotoId: photo.id,
      }).expect(201)
    ).body;
    expect(main).toMatchObject({ isDefault: true, building: 'عمارة 4', phone: '+218911234567', handling: ['fragile'], limit: 3 });
    expect(main.storefront.id).toBe(photo.id);
    expect(main.zone).toBeTruthy();
    const store = (await add(shop, 'المخزن', 'Ben Ashour').expect(201)).body;
    await add(shop, 'الفرع', 'Dahra').expect(201);
    expect((await add(shop, 'الرابع', 'Dahra').expect(409)).body.error).toBe('address_limit');

    // A photo that isn't the shop's own storefront is refused; clashing options too.
    expect((await add(shop, 'x', 'Dahra', { handling: ['no_open', 'try_on'] }).expect(422)).body.error).toBe('handling_clash');

    // An order copies the address as it is now; later edits leave it alone.
    const o = (await order(shop, main.id)).body;
    let row = (await pool.query('select pickup_address_id, pickup_label, pickup_note, pickup_phone from orders where id = $1', [o.id])).rows[0];
    expect(row).toEqual({ pickup_address_id: main.id, pickup_label: 'المحل', pickup_note: 'الباب الأزرق جنب الصيدلية', pickup_phone: '+218911234567' });

    // An older app sends only the name, pin and details: the newer fields stay.
    const edited = (await http().patch(`/api/seller/addresses/${main.id}`).set('Authorization', shop.auth).send({ label: 'المحل الجديد', ...site('Dahra'), details: 'الدور الأول' }).expect(200)).body;
    expect(edited).toMatchObject({ label: 'المحل الجديد', note: 'الباب الأزرق جنب الصيدلية', building: 'عمارة 4', isDefault: true });
    expect(edited.storefront.id).toBe(photo.id);
    row = (await pool.query('select pickup_label, pickup_details from orders where id = $1', [o.id])).rows[0];
    expect(row.pickup_label).toBe('المحل');

    // Clearing a field takes null.
    const cleared = (await http().patch(`/api/seller/addresses/${main.id}`).set('Authorization', shop.auth).send({ label: 'المحل الجديد', ...site('Dahra'), note: null, storefrontPhotoId: null }).expect(200)).body;
    expect(cleared.note).toBeNull();
    expect(cleared.storefront).toBeNull();
    expect((await pool.query('select address_id from photos where id = $1', [photo.id])).rows[0].address_id).toBeNull();

    // In use: can't go while its order is open; can once it's done.
    expect((await http().delete(`/api/seller/addresses/${main.id}`).set('Authorization', shop.auth).expect(409)).body.error).toBe('address_in_use');
    await pool.query(`update orders set status = 'delivered' where id = $1`, [o.id]);
    await http().delete(`/api/seller/addresses/${main.id}`).set('Authorization', shop.auth).expect(204);
    // The order still has its copy after the address is gone.
    row = (await pool.query('select pickup_address_id, pickup_label from orders where id = $1', [o.id])).rows[0];
    expect(row).toEqual({ pickup_address_id: null, pickup_label: 'المحل' });

    // The default moved to another; make-default switches it.
    let list = (await http().get('/api/seller/addresses').set('Authorization', shop.auth).expect(200)).body;
    expect(list.filter((a: { isDefault: boolean }) => a.isDefault)).toHaveLength(1);
    list = (await http().post(`/api/seller/addresses/${store.id}/default`).set('Authorization', shop.auth).expect(200)).body;
    expect(list[0]).toMatchObject({ id: store.id, isDefault: true });
    expect(list.filter((a: { isDefault: boolean }) => a.isDefault)).toHaveLength(1);

    // Down to one: the last stays.
    await http().delete(`/api/seller/addresses/${list[1].id}`).set('Authorization', shop.auth).expect(204);
    expect((await http().delete(`/api/seller/addresses/${store.id}`).set('Authorization', shop.auth).expect(409)).body.error).toBe('last_address');
  });

  it("won't take another shop's photo or address", async () => {
    const a = await login('0921200003', 'seller');
    const b = await login('0921200004', 'seller');
    await switchOn([a.id, b.id]);
    const jpeg = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#ffffff' } }).jpeg().toBuffer();
    const photo = (await http().post('/api/photos').set('Authorization', a.auth).field('kind', 'storefront').attach('photo', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' }).expect(201)).body;
    expect((await add(b, 'x', 'Dahra', { storefrontPhotoId: photo.id }).expect(422)).body.error).toBe('invalid_photo');
    const mine = (await add(a, 'A', 'Dahra').expect(201)).body;
    await http().patch(`/api/seller/addresses/${mine.id}`).set('Authorization', b.auth).send({ label: 'B', ...site('Dahra') }).expect(404);
    await http().delete(`/api/seller/addresses/${mine.id}`).set('Authorization', b.auth).expect(404);
    await http().post(`/api/seller/addresses/${mine.id}/default`).set('Authorization', b.auth).expect(404);
  });

  it('the office sees and fixes a shop’s addresses, and each change is in the audit log', async () => {
    const shop = await login('0921200005', 'seller');
    await switchOn([shop.id]);
    const a = (await add(shop, 'المحل', 'Dahra').expect(201)).body;
    const base = `/api/admin/sellers/${shop.id}/addresses`;
    expect((await http().get(base).set('Authorization', admin.auth).expect(200)).body).toHaveLength(1);
    const fixed = (await http().patch(`${base}/${a.id}`).set('Authorization', admin.auth).send({ label: 'المحل', ...site('Ben Ashour'), note: 'من الباب الخلفي' }).expect(200)).body;
    expect(fixed.note).toBe('من الباب الخلفي');
    const b = (await http().post(base).set('Authorization', admin.auth).send({ label: 'المخزن', ...site('Dahra') }).expect(201)).body;
    await http().post(`${base}/${b.id}/default`).set('Authorization', admin.auth).expect(200);
    await http().delete(`${base}/${a.id}`).set('Authorization', admin.auth).expect(204);
    // The shop's app sees the office's changes.
    const mine = (await http().get('/api/seller/addresses').set('Authorization', shop.auth).expect(200)).body;
    expect(mine.map((x: { id: string; isDefault: boolean }) => [x.id, x.isDefault])).toEqual([[b.id, true]]);
    const audit = (await pool.query(`select action from audit_log where action like 'address.%' and actor_id = $1 order by created_at`, [admin.id])).rows.map((r) => r.action);
    expect(audit).toEqual(['address.update', 'address.create', 'address.default', 'address.delete']);
    // A driver's id is not a shop; a shop can't use the office routes.
    await http().get(`/api/admin/sellers/${admin.id}/addresses`).set('Authorization', admin.auth).expect(404);
    await http().get(base).set('Authorization', shop.auth).expect(403);
  });
});
