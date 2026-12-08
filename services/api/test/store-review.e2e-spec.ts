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
import { LoginSmsService } from '../src/auth/login-sms.service';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const day = (offset: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tripoli' }).format(new Date(Date.now() + offset * 24 * 3600_000));

describeDb('store review access: a fixed code for listed reviewer phones (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  let admin: string;

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });
    await pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL, REDIS_URL: 'redis://unused:6379', JWT_ACCESS_SECRET: 'a'.repeat(32), SUPER_ADMIN_PHONE: '0910000000', FILES_DIR: filesDir });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config, kv)] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    await http().post('/api/auth/otp/request').send({ phone: '0910000000', app: 'admin' }).expect(200);
    const code = JSON.parse((await kv.list(DEV_SMS_LOG_KEY))[0]).message.match(/(\d{6})/)[1];
    admin = `Bearer ${(await http().post('/api/auth/otp/verify').send({ phone: '0910000000', app: 'admin', code }).expect(200)).body.accessToken}`;
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  it('lets a listed phone in with the fixed code, without an SMS, until the date', async () => {
    const put = (body: object) => http().put('/api/admin/settings/store-review').set('Authorization', admin).send(body);
    await put({ phones: ['0921000009'], code: '111111', until: day(10) }).expect(400);
    await put({ phones: ['0921000009'], code: '482913', until: day(90) }).expect(400);
    await put({ phones: ['0921000009'], code: '', until: day(10) }).expect(400);
    await put({ phones: ['0921000009'], code: '482913', until: day(10) }).expect(200);
    expect((await http().get('/api/admin/settings/store-review').set('Authorization', admin).expect(200)).body).toEqual({ phones: ['+218921000009'], code: '482913', until: day(10) });

    const before = (await kv.list(DEV_SMS_LOG_KEY)).length;
    await http().post('/api/auth/otp/request').send({ phone: '0921000009', app: 'seller' }).expect(200);
    expect((await kv.list(DEV_SMS_LOG_KEY)).length).toBe(before);
    await http().post('/api/auth/otp/verify').send({ phone: '0921000009', app: 'seller', code: '482913' }).expect(200);

    // Other phones still get their own code.
    await http().post('/api/auth/otp/request').send({ phone: '0921000008', app: 'seller' }).expect(200);
    await http().post('/api/auth/otp/verify').send({ phone: '0921000008', app: 'seller', code: '482913' }).expect(401);

    // After the last day, the fixed code stops working by itself.
    const loginSms = app.get(LoginSmsService);
    expect(await loginSms.reviewCode('+218921000009')).toBe('482913');
    expect(await loginSms.reviewCode('+218921000009', new Date(Date.now() + 12 * 24 * 3600_000))).toBeNull();

    // The code is never written to the audit log.
    const { rows } = await pool.query(`select data from audit_log where action = 'settings.store_review'`);
    expect(JSON.stringify(rows)).not.toContain('482913');

    // Turned off.
    await put({ phones: [], code: '', until: '' }).expect(200);
    expect(await loginSms.reviewCode('+218921000009')).toBeNull();
  });
});
