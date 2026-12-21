import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_FEATURE_SETTINGS, FeatureSettings } from '@wasly/shared';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DEV_SMS_LOG_KEY } from '../src/sms/sms-sender';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb('feature switches: off, chosen shops, everyone (e2e)', () => {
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
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  const withSwitch = (patch: Partial<FeatureSettings['switches']>, numbers: Partial<FeatureSettings['numbers']> = {}): FeatureSettings => ({
    switches: { ...DEFAULT_FEATURE_SETTINGS.switches, ...patch },
    numbers: { ...DEFAULT_FEATURE_SETTINGS.numbers, ...numbers },
  });

  it('starts all off, turns on for chosen shops and drivers only, then for everyone', async () => {
    const shop = await login('0921100001', 'seller');
    const otherShop = await login('0921100002', 'seller');
    const driver = await login('0931100001', 'driver');

    const start = await http().get('/api/admin/settings/features').set('Authorization', admin.auth).expect(200);
    expect(Object.values(start.body.switches).every((s) => (s as { mode: string }).mode === 'off')).toBe(true);
    expect(start.body.numbers.maxAddresses).toBe(3);
    const profile = await http().get('/api/seller/profile').set('Authorization', shop.auth).expect(200);
    expect(profile.body.features.handling).toBe(false);

    const found = await http().get('/api/admin/settings/features/person?phone=0921100001').set('Authorization', admin.auth).expect(200);
    expect(found.body).toMatchObject({ id: shop.id, role: 'seller' });
    await http().get('/api/admin/settings/features/person?phone=0910000000').set('Authorization', admin.auth).expect(404);
    const chosen = withSwitch({ handling: { mode: 'chosen', chosen: [shop.id] }, demandMap: { mode: 'chosen', chosen: [driver.id] } }, { maxAddresses: 2 });
    const saved = await http().put('/api/admin/settings/features').set('Authorization', admin.auth).send(chosen).expect(200);
    expect(saved.body.numbers.maxAddresses).toBe(2);
    expect(saved.body.people.map((p: { id: string }) => p.id).sort()).toEqual([shop.id, driver.id].sort());
    expect((await http().get('/api/seller/profile').set('Authorization', shop.auth)).body.features.handling).toBe(true);
    expect((await http().get('/api/seller/profile').set('Authorization', otherShop.auth)).body.features.handling).toBe(false);
    const me = await http().get('/api/driver/me').set('Authorization', driver.auth).expect(200);
    expect(me.body.features.demandMap).toBe(true);
    expect(me.body.features.handling).toBe(false);

    await http().put('/api/admin/settings/features').set('Authorization', admin.auth).send(withSwitch({ handling: { mode: 'everyone', chosen: [] } })).expect(200);
    expect((await http().get('/api/seller/profile').set('Authorization', otherShop.auth)).body.features.handling).toBe(true);

    const audit = await pool.query(`select count(*)::int as n from audit_log where action = 'settings.features'`);
    expect(audit.rows[0].n).toBe(2);
  });

  it('only the super admin changes the switches, and only shops and drivers can be chosen', async () => {
    await http().post('/api/admin/staff').set('Authorization', admin.auth).send({ phone: '0954400001', role: 'admin', name: 'Manager' }).expect(201);
    const manager = await login('0954400001', 'admin');
    await http().get('/api/admin/settings/features').set('Authorization', manager.auth).expect(200);
    await http().put('/api/admin/settings/features').set('Authorization', manager.auth).send(withSwitch({})).expect(403);
    const shop = await login('0921100003', 'seller');
    await http().get('/api/admin/settings/features').set('Authorization', shop.auth).expect(403);

    await http().put('/api/admin/settings/features').set('Authorization', admin.auth).send(withSwitch({ handling: { mode: 'chosen', chosen: [manager.id] } })).expect(400);
    await http().put('/api/admin/settings/features').set('Authorization', admin.auth).send(withSwitch({ handling: { mode: 'chosen', chosen: ['33333333-3333-4333-8333-333333333333'] } })).expect(400);
    await http().put('/api/admin/settings/features').set('Authorization', admin.auth).send(withSwitch({ handling: { mode: 'maybe', chosen: [] } as never })).expect(400);
    await http().put('/api/admin/settings/features').set('Authorization', admin.auth).send(withSwitch({}, { tryFee5: -5 })).expect(400);
  });
});
