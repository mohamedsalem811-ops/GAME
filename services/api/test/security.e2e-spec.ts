import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { lyd } from '@wasly/shared';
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
const ANY_ID = '00000000-0000-4000-8000-000000000000';

/** Security review: nobody reaches what isn't theirs, whatever they try. */
describeDb('security: who can reach what (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  type Who = { auth: string; id: string };
  const u: Record<string, Who> = {};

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

  /** Every route the API serves, read from the router itself, so a new route can't be forgotten here. */
  function routes(): { method: string; path: string }[] {
    const instance = app.getHttpAdapter().getInstance();
    const stack = (instance.router ?? instance._router).stack as { route?: { path: string; methods: Record<string, boolean> } }[];
    return stack
      .filter((l) => l.route)
      .flatMap((l) => Object.keys(l.route!.methods).filter((m) => m !== '_all').map((method) => ({ method, path: l.route!.path })));
  }
  const fill = (path: string) => path.replace(/:[a-zA-Z]+/g, (p) => (p === ':thread' ? 'seller_driver' : p === ':year' ? '2026' : p === ':month' ? '01' : ANY_ID));
  const call = (method: string, path: string, auth?: string) => {
    const r = (http() as unknown as Record<string, (p: string) => request.Test>)[method](fill(path));
    return auth ? r.set('Authorization', auth) : r;
  };

  let order: { id: string; locationToken: string | null };

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });
    await pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL, REDIS_URL: 'redis://unused:6379', JWT_ACCESS_SECRET: 'a'.repeat(32), SUPER_ADMIN_PHONE: '0910000000', FILES_DIR: filesDir });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config, kv)] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    await pool.query(`insert into app_settings (key, value) values ('dispatch', '{"stopMaxMeters":0}')`);
    u.admin = await login('0910000000', 'admin');
    await http().post('/api/admin/zones/load-draft').set('Authorization', u.admin.auth).expect(201);
    for (const [key, phone, role] of [['dispatcher', '0910000001', 'dispatcher'], ['support', '0910000002', 'support'], ['finance', '0910000003', 'finance']] as const) {
      await http().post('/api/admin/staff').set('Authorization', u.admin.auth).send({ phone, role }).expect(201);
      u[key] = await login(phone, 'admin');
    }
    u.sellerA = await login('0921111111', 'seller');
    u.sellerB = await login('0921111112', 'seller');
    for (const [key, phone] of [['driverA', '0930000101'], ['driverB', '0930000102']]) {
      u[key] = await login(phone, 'driver');
      await pool.query(`update users set status = 'active' where id = $1`, [u[key].id]);
      await signCurrentContract(pool, u[key].id);
      await pool.query(`update driver_profiles set vehicle_type = 'motorbike' where user_id = $1`, [u[key].id]);
    }
    const address = (await http().post('/api/seller/addresses').set('Authorization', u.sellerA.auth).send({ label: 'Shop', ...site('Dahra') }).expect(201)).body;
    order = (
      await http()
        .post('/api/seller/orders')
        .set('Authorization', u.sellerA.auth)
        .send({
          pickup: { addressId: address.id },
          drop: { point: site('Ben Ashour') },
          parcel: { size: 'shoebox' },
          vehicle: 'motorbike',
          paymentMethod: 'cash',
          feePayer: 'recipient',
          goodsAmount: lyd(50),
          recipient: { name: 'Sara', phone: '0925551234' },
        })
        .expect(201)
    ).body;
    await http().put('/api/driver/online').set('Authorization', u.driverA.auth).send({ online: true }).expect(200);
    await http().post('/api/driver/location').set('Authorization', u.driverA.auth).send({ ...site('Dahra'), accuracy: 8 }).expect(204);
    await app.get(DispatchService).tick();
    const offer = (await http().get('/api/driver/work').set('Authorization', u.driverA.auth)).body.offer;
    await http().post(`/api/driver/offers/${offer.id}/accept`).set('Authorization', u.driverA.auth).expect(200);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  it('turns away every non-public route without a sign-in, and a forged one', async () => {
    const open = /^\/api\/(auth\/(otp|refresh|logout|login$|device\/login$|passkey\/login)|public\/|health|photos\/:id\/file|voice\/|errors$)/;
    const list = routes().filter((r) => !open.test(r.path));
    expect(list.length).toBeGreaterThan(100);
    for (const r of list) {
      const res = await call(r.method, r.path);
      expect(res.status, `${r.method} ${r.path}`).toBe(401);
    }
    const forged = 'Bearer ' + Buffer.from('{"alg":"none"}').toString('base64url') + '.' + Buffer.from(JSON.stringify({ sub: u.admin.id, role: 'super_admin' })).toString('base64url') + '.';
    expect((await http().get('/api/admin/staff').set('Authorization', forged)).status).toBe(401);
  });

  it('keeps sellers and drivers out of every dashboard route', async () => {
    const list = routes().filter((r) => r.path.startsWith('/api/admin'));
    for (const r of list) {
      for (const who of ['sellerA', 'driverA']) {
        const res = await call(r.method, r.path, u[who].auth);
        expect(res.status, `${who} ${r.method} ${r.path}`).toBe(403);
      }
    }
  });

  it('keeps each app to its own people', async () => {
    for (const r of routes().filter((x) => x.path.startsWith('/api/seller/'))) {
      expect((await call(r.method, r.path, u.driverA.auth)).status, `driver ${r.method} ${r.path}`).toBe(403);
      expect((await call(r.method, r.path, u.dispatcher.auth)).status, `staff ${r.method} ${r.path}`).toBe(403);
    }
    for (const path of ['/api/driver/work', '/api/driver/money', '/api/driver/me']) {
      expect((await http().get(path).set('Authorization', u.sellerA.auth)).status, path).toBe(403);
    }
  });

  it("never shows one seller or driver another's order", async () => {
    const asB = (path: string) => http().get(path).set('Authorization', u.sellerB.auth);
    expect((await asB(`/api/seller/orders/${order.id}`)).status).toBe(404);
    expect((await asB(`/api/seller/orders/${order.id}/live`)).status).toBe(404);
    expect((await asB(`/api/seller/orders/${order.id}/chat`)).status).toBe(404);
    expect((await http().post(`/api/seller/orders/${order.id}/cancel`).set('Authorization', u.sellerB.auth).send({})).status).toBe(404);
    expect((await asB('/api/seller/orders')).body.orders).toHaveLength(0);
    expect((await http().get(`/api/driver/orders/${order.id}/chat/seller_driver`).set('Authorization', u.driverB.auth)).status).toBe(404);
    expect((await http().post('/api/driver/job/arrived').set('Authorization', u.driverB.auth)).status).toBe(404);
    // Not a ticket, a claim or a return check on someone else's order.
    expect((await http().post('/api/support/tickets').set('Authorization', u.sellerB.auth).send({ orderId: order.id, category: 'order', text: 'Not mine' })).status).toBe(404);
    expect((await http().post(`/api/support/returns/${order.id}`).set('Authorization', u.sellerB.auth).send({ ok: true })).status).toBe(404);
  });

  it("won't attach another person's photo, and photo links can't be guessed or reused", async () => {
    const jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#808080' } }).jpeg().toBuffer();
    const theirs = (await http().post('/api/photos').set('Authorization', u.driverB.auth).field('kind', 'pickup').attach('photo', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' }).expect(201)).body;
    expect((await http().post('/api/driver/job/picked-up').set('Authorization', u.driverA.auth).send({ photoIds: [theirs.id] })).status).toBeGreaterThanOrEqual(400);
    const url = new URL(theirs.url);
    expect((await http().get(`${url.pathname}${url.search}`)).status).toBe(200);
    expect((await http().get(`${url.pathname}?e=${url.searchParams.get('e')}&s=${'0'.repeat(url.searchParams.get('s')!.length)}`)).status).toBe(404);
    expect((await http().get(`${url.pathname}?e=${Number(url.searchParams.get('e')) + 3600}&s=${url.searchParams.get('s')}`)).status).toBe(404);
    // Not an image at all.
    expect((await http().post('/api/photos').set('Authorization', u.driverA.auth).field('kind', 'pickup').attach('photo', Buffer.from('<script>x</script>'), { filename: 'p.jpg', contentType: 'image/jpeg' })).status).toBe(422);
  });

  it('gives each staff role only its own powers', async () => {
    const as = (who: string, method: 'get' | 'post' | 'put', path: string) => http()[method](`/api${path}`).set('Authorization', u[who].auth);
    expect((await as('dispatcher', 'get', '/admin/money')).status).toBe(403);
    expect((await as('support', 'post', `/admin/money/drivers/${u.driverA.id}/settle`).send({ amount: 1 })).status).toBe(403);
    expect((await as('finance', 'post', `/admin/orders/${order.id}/assign`).send({ driverId: u.driverB.id })).status).toBe(403);
    expect((await as('finance', 'post', `/admin/orders/${order.id}/cancel`).send({ reason: 'nope' })).status).toBe(403);
    expect((await as('dispatcher', 'put', '/admin/settings/pricing').send({})).status).toBe(403);
    expect((await as('dispatcher', 'post', '/admin/staff').send({ phone: '0910000009', role: 'super_admin' })).status).toBe(403);
    expect((await as('support', 'get', '/admin/audit')).status).toBe(403);
    expect((await as('support', 'get', '/admin/dev/sms-log')).status).toBe(403);
  });

  it('cannot be fooled by bad input', async () => {
    // SQL in a search box is just text.
    const res = await http().get(`/api/admin/search?q=${encodeURIComponent("' or 1=1; drop table orders; --")}`).set('Authorization', u.admin.auth);
    expect(res.status).toBe(200);
    expect((await pool.query('select count(*)::int as n from orders')).rows[0].n).toBe(1);
    // Wrong types and unknown fields are refused before they reach the database.
    expect((await http().post('/api/public/locate/xxxxxxxxxxxxxxxx').send({ lat: 'a', lng: 13 })).status).toBe(400);
    expect([400, 404]).toContain((await http().get('/api/public/track/..%2F..%2Fetc%2Fpasswd')).status);
    expect((await http().post('/api/auth/otp/verify').send({ phone: '0921111111', app: 'seller', code: '000000' })).status).toBeGreaterThanOrEqual(400);
  });
  it('a repeated tap with the same key places one order, not two', async () => {
    const list = (await http().get('/api/seller/addresses').set('Authorization', u.sellerA.auth)).body;
    const address = Array.isArray(list) ? list[0] : list.addresses[0];
    const body = { pickup: { addressId: address.id }, drop: { point: site('Ben Ashour') }, parcel: { size: 'shoebox' }, vehicle: 'motorbike', paymentMethod: 'cash', feePayer: 'seller', goodsAmount: 0, recipient: { name: 'Ali', phone: '0925551235' } };
    const place = (key: string) => http().post('/api/seller/orders').set('Authorization', u.sellerA.auth).set('Idempotency-Key', key).send(body);
    const before = (await pool.query('select count(*)::int n from orders')).rows[0].n;
    const first = await place('tap-0000000001');
    const again = await place('tap-0000000001');
    expect(first.status).toBe(201);
    expect(again.status).toBe(201);
    expect(again.body.id).toBe(first.body.id);
    expect((await pool.query('select count(*)::int n from orders')).rows[0].n).toBe(before + 1);
    // Another seller using the same key gets nothing of the first.
    const other = await http().post('/api/seller/orders').set('Authorization', u.sellerB.auth).set('Idempotency-Key', 'tap-0000000001').send(body);
    expect(other.body.id).not.toBe(first.body.id);
    // A new key is a new order.
    expect((await place('tap-0000000002')).body.id).not.toBe(first.body.id);
  });
});
