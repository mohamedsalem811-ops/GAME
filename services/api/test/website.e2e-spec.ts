import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_WEBSITE_SETTINGS } from '@wasly/shared';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DEV_SMS_LOG_KEY } from '../src/sms/sms-sender';
import { TRIPOLI_SITES } from '../src/pricing/tripoli-draft';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const site = (nameEn: string) => {
  const s = TRIPOLI_SITES.find((x) => x.nameEn === nameEn)!;
  return { lat: s.lat, lng: s.lng };
};

describeDb('website: prices, call-me requests and the lost-link lookup (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  let admin: string;
  let seller: { auth: string; id: string };

  async function login(phone: string, appName: string) {
    const e164 = `+218${phone.slice(1)}`;
    await kv.del(`otp:cooldown:${e164}`);
    await http().post('/api/auth/otp/request').send({ phone, app: appName }).expect(200);
    const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
    const code = entries.find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
    const res = await http().post('/api/auth/otp/verify').send({ phone, app: appName, code }).expect(200);
    if (appName === 'seller') await http().post('/api/me/terms').set('Authorization', `Bearer ${res.body.accessToken}`).send({ version: 1 }).expect(200);
    return { auth: `Bearer ${res.body.accessToken}`, id: res.body.user.id as string };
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
    admin = (await login('0910000000', 'admin')).auth;
    await http().post('/api/admin/zones/load-draft').set('Authorization', admin).expect(201);
    seller = await login('0921111111', 'seller');
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  it('hides prices until the super admin turns them on, then prices any two zones', async () => {
    let s = (await http().get('/api/public/site').expect(200)).body;
    expect(s).toMatchObject({ showPrices: false, zones: [] });
    expect(s.settings).not.toHaveProperty('showPrices');
    const ids = (await http().get('/api/admin/zones').set('Authorization', admin).expect(200)).body.map((z: { id: string }) => z.id);
    await http().get(`/api/public/site/price?from=${ids[0]}&to=${ids[1]}&vehicle=motorbike`).expect(404);

    const next = { ...DEFAULT_WEBSITE_SETTINGS, showPrices: true, supportWhatsapp: '0911234567' };
    await http().put('/api/admin/settings/website').set('Authorization', seller.auth).send(next).expect(403);
    await http().put('/api/admin/settings/website').set('Authorization', admin).send({ ...next, sellerAndroidUrl: 'not a link' }).expect(400);
    await http().put('/api/admin/settings/website').set('Authorization', admin).send(next).expect(200);

    s = (await http().get('/api/public/site').expect(200)).body;
    expect(s.showPrices).toBe(true);
    expect(s.settings.supportWhatsapp).toBe('0911234567');
    expect(s.zones.length).toBeGreaterThan(5);
    const [a, b] = s.zones;
    const p = (await http().get(`/api/public/site/price?from=${a.id}&to=${b.id}&vehicle=motorbike`).expect(200)).body;
    expect(p.price).toBeGreaterThan(0);
    // Same price both ways, as in the app.
    expect((await http().get(`/api/public/site/price?from=${b.id}&to=${a.id}&vehicle=motorbike`)).body.price).toBe(p.price);
    await http().get(`/api/public/site/price?from=${a.id}&to=nope&vehicle=motorbike`).expect(400);
  });

  it('keeps call-me requests for the office, once per number, and drops bots', async () => {
    await http().post('/api/public/site/leads').send({ kind: 'seller', name: 'Lina', phone: '0922223333', extra: 'Boutique Lina' }).expect(200);
    await http().post('/api/public/site/leads').send({ kind: 'seller', name: 'Lina S', phone: '+218922223333', extra: 'Boutique Lina' }).expect(200);
    await http().post('/api/public/site/leads').send({ kind: 'driver', name: 'Ali', phone: '0933334444', extra: 'motorbike' }).expect(200);
    await http().post('/api/public/site/leads').send({ kind: 'driver', name: 'Bot', phone: '0933335555', website: 'spam' }).expect(400);
    await http().post('/api/public/site/leads').send({ kind: 'seller', name: 'X', phone: '123' }).expect(400);

    await http().get('/api/admin/leads').set('Authorization', seller.auth).expect(403);
    const list = (await http().get('/api/admin/leads').set('Authorization', admin).expect(200)).body;
    expect(list).toHaveLength(2);
    const lina = list.find((l: { kind: string }) => l.kind === 'seller');
    expect(lina).toMatchObject({ name: 'Lina S', phone: '+218922223333', status: 'new' });
    expect((await http().get('/api/admin/leads/count').set('Authorization', admin)).body.new).toBe(2);

    await http().patch(`/api/admin/leads/${lina.id}`).set('Authorization', admin).send({ status: 'called', note: 'Visiting Sunday' }).expect(200);
    expect((await http().get('/api/admin/leads?status=new').set('Authorization', admin)).body).toHaveLength(1);
    expect((await http().get('/api/admin/leads/count').set('Authorization', admin)).body.new).toBe(1);
  });

  it('opens an order from its number and the recipient phone, and nothing else', async () => {
    await http().post('/api/seller/addresses').set('Authorization', seller.auth).send({ label: 'Shop', ...site('Dahra') }).expect(201);
    const [address] = (await http().get('/api/seller/addresses').set('Authorization', seller.auth)).body;
    const order = (
      await http()
        .post('/api/seller/orders')
        .set('Authorization', seller.auth)
        .send({
          pickup: { addressId: address.id },
          drop: { point: site('Ben Ashour') },
          parcel: { size: 'shoebox' },
          vehicle: 'motorbike',
          paymentMethod: 'cash',
          feePayer: 'recipient',
          goodsAmount: 100_000,
          recipient: { name: 'Sara', phone: '0925551234' },
        })
        .expect(201)
    ).body;
    const { rows } = await pool.query('select track_token from orders where id = $1', [order.id]);
    const found = (await http().post('/api/public/site/lookup').send({ code: order.code, phone: '0925551234' }).expect(200)).body;
    expect(found.path).toBe(`/t/${rows[0].track_token}`);
    // Without the WS- prefix, in lower case, and in international form.
    const n = order.code.replace('WS-', '');
    expect((await http().post('/api/public/site/lookup').send({ code: `ws-${n}`, phone: '+218925551234' }).expect(200)).body).toEqual(found);
    expect((await http().post('/api/public/site/lookup').send({ code: n, phone: '0925551234' }).expect(200)).body).toEqual(found);
    // A wrong phone and a wrong number look the same.
    await http().post('/api/public/site/lookup').send({ code: order.code, phone: '0925551235' }).expect(404);
    await http().post('/api/public/site/lookup').send({ code: 'WS-999999', phone: '0925551234' }).expect(404);
    await http().post('/api/public/site/lookup').send({ code: 'hello', phone: '0925551234' }).expect(400);
    // Old orders are not found.
    await pool.query(`update orders set created_at = now() - interval '31 days' where id = $1`, [order.id]);
    await http().post('/api/public/site/lookup').send({ code: order.code, phone: '0925551234' }).expect(404);
  });
});
