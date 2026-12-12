import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DEV_SMS_LOG_KEY } from '../src/sms/sms-sender';
import { scrub } from '../src/errors/errors.service';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describe('scrub', () => {
  it('removes phone numbers, link secrets and tokens', () => {
    expect(scrub('call 0912345678 or +218923456789')).toBe('call 09•••••••• or 09••••••••');
    expect(scrub('GET /t/Ab3dEf6hIj9kLm1n failed')).toBe('GET /t/… failed');
    expect(scrub('/api/photos/x/file?e=123&s=abcdef')).toBe('/api/photos/x/file?e=…&s=…');
    expect(scrub('Bearer eyJhbGc.eyJzdWIi.sig')).toBe('Bearer …');
  });
});

describeDb('error log (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());

  async function login(phone: string, appName: string) {
    const e164 = `+218${phone.slice(1)}`;
    await http().post('/api/auth/otp/request').send({ phone, app: appName }).expect(200);
    const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
    const code = entries.find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
    const res = await http().post('/api/auth/otp/verify').send({ phone, app: appName, code }).expect(200);
    // Sellers accept the terms before ordering; every test seller has.
    if (appName === 'seller' && res.status === 200) await http().post('/api/me/terms').set('Authorization', `Bearer ${res.body.accessToken}`).send({ version: 1 }).expect(200);
    return `Bearer ${res.body.accessToken}`;
  }

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });
    await pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL, REDIS_URL: 'redis://unused:6379', JWT_ACCESS_SECRET: 'a'.repeat(32), SUPER_ADMIN_PHONE: '0910000000', FILES_DIR: filesDir });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config, kv)] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  it('keeps app crashes, grouped, with nothing personal in them', async () => {
    const crash = { source: 'seller', message: 'Cannot read property name of undefined (order 0921234567)', stack: 'TypeError\n    at OrderScreen (order.tsx:42)', route: '/orders/abc?x=1', version: '1.0.0', platform: 'android', fatal: true };
    await http().post('/api/errors').send(crash).expect(204);
    await http().post('/api/errors').send({ ...crash, message: 'Cannot read property name of undefined (order 0927654321)' }).expect(204);
    await http().post('/api/errors').send({ source: 'api', message: 'pretend' }).expect(400);
    await http().post('/api/errors').send({ source: 'seller', message: 'x'.repeat(501) }).expect(400);

    const admin = await login('0910000000', 'admin');
    const list = (await http().get('/api/admin/errors').set('Authorization', admin).expect(200)).body;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ source: 'seller', count: 2, resolvedAt: null, context: { route: '/orders/abc', version: '1.0.0', platform: 'android', fatal: true } });
    expect(JSON.stringify(list)).not.toMatch(/092\d{7}/);

    await http().post(`/api/admin/errors/${list[0].fingerprint}/resolve`).set('Authorization', admin).expect(204);
    expect((await http().get('/api/admin/errors').set('Authorization', admin)).body[0].resolvedAt).not.toBeNull();
    // It happens again: open again.
    await http().post('/api/errors').send(crash).expect(204);
    expect((await http().get('/api/admin/errors').set('Authorization', admin)).body[0]).toMatchObject({ count: 3, resolvedAt: null });

    const seller = await login('0921111111', 'seller');
    expect((await http().get('/api/admin/errors').set('Authorization', seller)).status).toBe(403);
  });

  it('records an unexpected server error and still answers 500', async () => {
    const seller = await login('0921111112', 'seller');
    await pool.query('alter table zones rename to zones_away');
    try {
      const res = await http().get('/api/seller/zones').set('Authorization', seller);
      expect(res.status).toBe(500);
      expect(JSON.stringify(res.body)).not.toMatch(/zones_away|select/i);
    } finally {
      await pool.query('alter table zones_away rename to zones');
    }
    await new Promise((r) => setTimeout(r, 100));
    const row = (await pool.query(`select * from error_groups where source = 'api'`)).rows[0];
    expect(row.context.route).toBe('GET /api/seller/zones');
    expect(row.count).toBe(1);
  });

  it('drops a flood from one phone quietly', async () => {
    for (let i = 0; i < 70; i++) await http().post('/api/errors').send({ source: 'driver', message: `loop ${i % 2 ? 'a' : 'b'}` });
    const n = (await pool.query(`select coalesce(sum(count), 0)::int n from error_groups where source = 'driver'`)).rows[0].n;
    expect(n).toBeLessThanOrEqual(60);
  });
});
