import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { ConsoleSmsSender, DEV_SMS_LOG_KEY, SMS_SENDER, SmsSender } from '../src/sms/sms-sender';
import { createHash } from 'node:crypto';

/**
 * Runs against a real PostgreSQL/PostGIS database (DATABASE_URL).
 * Skipped when no database is configured.
 */
const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb('auth flow (e2e)', () => {
  let app: INestApplication;
  const kv = new MemoryKvStore();
  /** Clears the wrong-password counts for a number (they are keyed by its password round and place). */
  const clearPasswordFails = async (e164: string) => {
    const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
    const { rows } = await pool.query<{ r: string | null }>('select floor(extract(epoch from password_changed_at))::text as r from users where phone = $1', [e164]);
    await pool.end();
    const round = rows[0]?.r ?? '0';
    for (const ip of ['', '::ffff:127.0.0.1', '127.0.0.1', '::1', '10.9.9.9']) await kv.del(`pw:fail:${e164}:${round}:${ip}`);
    await kv.del(`pw:fail:${e164}:${round}`);
  };
  const http = () => request(app.getHttpServer());
  /** Phones that got a real SMS (the test sender also keeps each code in the log). */
  const smsSentTo: string[] = [];
  const testSms = new ConsoleSmsSender(kv);
  const sms: SmsSender = {
    sendLoginCode: (phone, length) => (smsSentTo.push(phone), testSms.sendLoginCode(phone, length)),
    send: (phone, message) => testSms.send(phone, message),
  };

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
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config, kv)] })
      .overrideProvider(SMS_SENDER)
      .useValue(sms)
      .compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    // As on the server: the caller's own address comes from the proxy in front.
    app.getHttpAdapter().getInstance().set('trust proxy', 'loopback, linklocal, uniquelocal');
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
  });

  it('reports health', async () => {
    expect((await http().get('/api/health').expect(200)).body).toMatchObject({ status: 'ok', service: 'wasly-api', env: 'local' });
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
    // Two requests refreshing at the same moment both succeed.
    await http().post('/api/auth/refresh').send({ refreshToken: res.body.refreshToken }).expect(200);
    // After the grace period the old token is dead.
    await kv.del(`refresh:grace:${createHash('sha256').update(res.body.refreshToken).digest('hex')}`);
    await http().post('/api/auth/refresh').send({ refreshToken: res.body.refreshToken }).expect(401);
  });

  it('lets the super admin turn login SMS off: codes go to the dashboard, the super admin still gets an SMS', async () => {
    const admin = await login('0910000000', 'admin');
    const auth = { Authorization: `Bearer ${admin.body.accessToken}` };
    await http().get('/api/admin/settings/login-sms').set(auth).expect(200, { enabled: true });
    await http().put('/api/admin/settings/login-sms').set(auth).send({ enabled: false }).expect(200, { enabled: false });

    smsSentTo.length = 0;
    const seller = await login('0921111111', 'seller');
    expect(seller.status).toBe(200);
    expect(smsSentTo).toEqual([]);
    const log = await http().get('/api/admin/dev/sms-log').set(auth).expect(200);
    expect(log.body[0].phone).toBe('+218921111111');

    await login('0910000000', 'admin');
    expect(smsSentTo).toEqual(['+218910000000']);

    const sellerAuth = { Authorization: `Bearer ${seller.body.accessToken}` };
    await http().put('/api/admin/settings/login-sms').set(sellerAuth).send({ enabled: true }).expect(403);
    await http().put('/api/admin/settings/login-sms').set(auth).send({ enabled: true }).expect(200);
    await login('0921111111', 'seller');
    expect(smsSentTo).toEqual(['+218910000000', '+218921111111']);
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

  describe('passwords', () => {
    const phone = '0945555555';
    const e164 = '+218945555555';
    const tok = (t: string) => ({ Authorization: `Bearer ${t}` });

    it('a new number confirms by SMS code, then must set a password', async () => {
      const first = await http().post('/api/auth/login').send({ phone, app: 'seller', password: 'whatever1' }).expect(409);
      expect(first.body.error).toBe('password_not_set');
      const res = await login(phone, 'seller');
      expect(res.status).toBe(200);
      expect(res.body.user).toMatchObject({ hasPassword: false, mustChangePassword: false });
      const weak = await http().post('/api/auth/password').set(tok(res.body.accessToken)).send({ password: '12345678' }).expect(400);
      expect(weak.body.error).toBe('password_too_easy');
      const set = await http().post('/api/auth/password').set(tok(res.body.accessToken)).send({ password: 'shop-tripoli-1' }).expect(200);
      expect(set.body.user).toMatchObject({ hasPassword: true, mustChangePassword: false });
      // The old session ended: password changes sign out everywhere else.
      await http().post('/api/auth/refresh').send({ refreshToken: res.body.refreshToken }).expect(401);
    });

    it('signs in with the password, and locks the number after 5 wrong ones', async () => {
      const ok = await http().post('/api/auth/login').send({ phone, app: 'seller', password: 'shop-tripoli-1' }).expect(200);
      expect(ok.body.user.phone).toBe(e164);
      for (let i = 0; i < 5; i++) {
        const bad = await http().post('/api/auth/login').send({ phone, app: 'seller', password: 'nope-nope' }).expect(401);
        expect(bad.body.error).toBe('wrong_password');
      }
      const locked = await http().post('/api/auth/login').send({ phone, app: 'seller', password: 'shop-tripoli-1' }).expect(429);
      expect(locked.body.error).toBe('too_many_attempts');
      // Someone guessing elsewhere does not lock the owner out of their own place.
      await http().post('/api/auth/login').set('X-Forwarded-For', '10.9.9.9').send({ phone, app: 'seller', password: 'shop-tripoli-1' }).expect(200);
      await clearPasswordFails(e164);
    });

    it('tries sent at the same moment still stop at the limit', async () => {
      const tries = await Promise.all(Array.from({ length: 12 }, () => http().post('/api/auth/login').send({ phone, app: 'seller', password: 'wrong-wrong' })));
      expect(tries.filter((t) => t.status === 401).length).toBe(5);
      expect(tries.filter((t) => t.status === 429).length).toBe(7);
      await clearPasswordFails(e164);
    });

    it('changing the password needs the current one, and ends sign-ins from before at once', async () => {
      const s = await http().post('/api/auth/login').send({ phone, app: 'seller', password: 'shop-tripoli-1' }).expect(200);
      const other = await http().post('/api/auth/login').send({ phone, app: 'seller', password: 'shop-tripoli-1' }).expect(200);
      const no = await http().post('/api/auth/password').set(tok(s.body.accessToken)).send({ password: 'new-pass-22' }).expect(400);
      expect(no.body.error).toBe('current_password_needed');
      // Access tokens carry whole seconds: the change must come in a later second than the old sign-in.
      await new Promise((r) => setTimeout(r, 1100));
      const changed = await http().post('/api/auth/password').set(tok(s.body.accessToken)).send({ password: 'new-pass-22', currentPassword: 'shop-tripoli-1' }).expect(200);
      await http().get('/api/me').set(tok(other.body.accessToken)).expect(401);
      await http().get('/api/me').set(tok(changed.body.accessToken)).expect(200);
      await http().post('/api/auth/login').send({ phone, app: 'seller', password: 'new-pass-22' }).expect(200);
    });

    it('a forgotten password: the SMS code signs in, but a new password comes first, and phone keys are removed', async () => {
      const s = await http().post('/api/auth/login').send({ phone, app: 'seller', password: 'new-pass-22' }).expect(200);
      const key = await http().post('/api/auth/device').set(tok(s.body.accessToken)).send({ label: 'iPhone' }).expect(201);
      const viaKey = await http().post('/api/auth/device/login').send({ ...key.body, app: 'seller' }).expect(200);
      expect(viaKey.body.user.phone).toBe(e164);
      await http().post('/api/auth/device/login').send({ ...key.body, secret: 'x'.repeat(43), app: 'seller' }).expect(401);

      const reset = await login(phone, 'seller');
      expect(reset.body.user.mustChangePassword).toBe(true);
      // Only this session must choose: Face ID on the person's own phone keeps working meanwhile.
      await http().post('/api/auth/device/login').send({ ...key.body, app: 'seller' }).expect(200);
      // Until the new password, the code session reaches only the sign-in routes.
      const blocked = await http().get('/api/seller/orders').set(tok(reset.body.accessToken)).expect(403);
      expect(blocked.body.error).toBe('password_change_required');
      const me = await http().get('/api/me').set(tok(reset.body.accessToken)).expect(200);
      expect(me.body.mustChangePassword).toBe(true);
      // The reset carries over a refresh.
      const again = await http().post('/api/auth/refresh').send({ refreshToken: reset.body.refreshToken }).expect(200);
      expect(again.body.user.mustChangePassword).toBe(true);
      await new Promise((r) => setTimeout(r, 1100));
      const set = await http().post('/api/auth/password').set(tok(again.body.accessToken)).send({ password: 'fresh-pass-33' }).expect(200);
      expect(set.body.user.mustChangePassword).toBe(false);
      await http().post('/api/auth/device/login').send({ ...key.body, app: 'seller' }).expect(401);
      const methods = await http().get('/api/auth/methods').set(tok(set.body.accessToken)).expect(200);
      expect(methods.body).toMatchObject({ hasPassword: true, devices: [], passkeys: [] });
    });

    it('the super admin gives a temporary password; it must be changed at first sign-in', async () => {
      const admin = await login('0910000000', 'admin');
      const staff = await http().post('/api/admin/staff').set(tok(admin.body.accessToken)).send({ phone: '0917777777', role: 'finance', name: 'Finance' }).expect(201);
      await http().post(`/api/admin/users/${staff.body.id}/temporary-password`).set(tok(admin.body.accessToken)).send({ password: 'temp-pass-44' }).expect(200);
      const first = await http().post('/api/auth/login').send({ phone: '0917777777', app: 'admin', password: 'temp-pass-44' }).expect(200);
      expect(first.body.user).toMatchObject({ role: 'finance', mustChangePassword: true });
      await http().post('/api/auth/password').set(tok(first.body.accessToken)).send({ password: 'my-own-pass-55' }).expect(200);
      // Staff cannot hand out passwords.
      const fin = await http().post('/api/auth/login').send({ phone: '0917777777', app: 'admin', password: 'my-own-pass-55' }).expect(200);
      await http().post(`/api/admin/users/${staff.body.id}/temporary-password`).set(tok(fin.body.accessToken)).send({ password: 'temp-pass-66' }).expect(403);
    });

    it('offers passkey sign-in options without an account', async () => {
      const res = await http().post('/api/auth/passkey/login/options').send({}).expect(200);
      expect(res.body.challengeId).toMatch(/^[0-9a-f-]{36}$/);
      expect(res.body.options.rpId).toBe('localhost');
      const bad = await http()
        .post('/api/auth/passkey/login')
        .send({ challengeId: res.body.challengeId, app: 'admin', response: { id: 'abc', rawId: 'abc', type: 'public-key', response: {} } })
        .expect(401);
      expect(bad.body.error).toBe('passkey_failed');
    });
  });
});
