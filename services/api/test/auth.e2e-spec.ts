import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DEV_SMS_LOG_KEY } from '../src/sms/sms-sender';

/**
 * Runs against a real PostgreSQL/PostGIS database (DATABASE_URL).
 * Skipped when no database is configured.
 */
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb('auth flow (e2e)', () => {
  let app: INestApplication;
  const kv = new MemoryKvStore();
  const http = () => request(app.getHttpServer());

  async function lastCode(phone: string): Promise<string> {
    const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
    const entry = entries.find((e: { phone: string }) => e.phone === phone);
    return entry.message.match(/(\d{6})/)[1];
  }

  async function login(phone: string, appName: string) {
    const e164 = `+218${phone.slice(1)}`;
    // Tests log in with the same number several times; skip the resend cooldown.
    await kv.del(`otp:cooldown:${e164}`);
    await http().post('/api/auth/otp/request').send({ phone, app: appName }).expect(200);
    const code = await lastCode(e164);
    return http().post('/api/auth/otp/verify').send({ phone, app: appName, code });
  }

  beforeAll(async () => {
    const pool = new Pool({ connectionString: DATABASE_URL });
    await pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    await pool.end();
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL,
      REDIS_URL: 'redis://unused:6379',
      JWT_ACCESS_SECRET: 'a'.repeat(32),
      JWT_REFRESH_SECRET: 'b'.repeat(32),
      SUPER_ADMIN_PHONE: '0910000000',
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config, kv)] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('reports health', async () => {
    await http().get('/api/health').expect(200, { status: 'ok', service: 'wasly-api' });
  });

  it('rejects an invalid phone', async () => {
    const res = await http().post('/api/auth/otp/request').send({ phone: '123', app: 'seller' }).expect(400);
    expect(res.body.error).toBe('invalid_phone');
  });

  it('signs up a seller on first login and returns tokens', async () => {
    const res = await login('0921111111', 'seller');
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ phone: '+218921111111', role: 'seller', status: 'active' });
    const me = await http().get('/api/me').set('Authorization', `Bearer ${res.body.accessToken}`).expect(200);
    expect(me.body.role).toBe('seller');
  });

  it('creates drivers as pending until office registration', async () => {
    const res = await login('0932222222', 'driver');
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ role: 'driver', status: 'pending' });
  });

  it('keeps a seller out of the driver app and strangers out of the dashboard', async () => {
    const asDriver = await login('0921111111', 'driver');
    expect(asDriver.status).toBe(403);
    expect(asDriver.body.error).toBe('not_allowed_in_app');
    const stranger = await login('0943333333', 'admin');
    expect(stranger.status).toBe(403);
  });

  it('rotates refresh tokens', async () => {
    const res = await login('0921111111', 'seller');
    const refreshed = await http().post('/api/auth/refresh').send({ refreshToken: res.body.refreshToken }).expect(200);
    expect(refreshed.body.accessToken).toBeTruthy();
    await http().post('/api/auth/refresh').send({ refreshToken: res.body.refreshToken }).expect(401);
  });

  it('lets the super admin add staff, and only the super admin', async () => {
    const admin = await login('0910000000', 'admin');
    expect(admin.body.user.role).toBe('super_admin');
    const token = admin.body.accessToken;
    await http()
      .post('/api/admin/staff')
      .set('Authorization', `Bearer ${token}`)
      .send({ phone: '0954444444', role: 'finance', name: 'Finance One' })
      .expect(201);
    const staff = await http().get('/api/admin/staff').set('Authorization', `Bearer ${token}`).expect(200);
    expect(staff.body.map((u: { role: string }) => u.role)).toEqual(['super_admin', 'finance']);

    const finance = await login('0954444444', 'admin');
    await http()
      .post('/api/admin/staff')
      .set('Authorization', `Bearer ${finance.body.accessToken}`)
      .send({ phone: '0955555555', role: 'admin' })
      .expect(403);
  });
});
