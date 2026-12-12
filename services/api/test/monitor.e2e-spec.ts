import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lyd } from '@wasly/shared';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DEV_SMS_LOG_KEY } from '../src/sms/sms-sender';
import { TRIPOLI_SITES } from '../src/pricing/tripoli-draft';
import { MonitorService } from '../src/monitor/monitor.service';
import { ErrorsService } from '../src/errors/errors.service';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const site = (nameEn: string) => {
  const s = TRIPOLI_SITES.find((x) => x.nameEn === nameEn)!;
  return { lat: s.lat, lng: s.lng };
};

describeDb('system watch: error spikes, stuck orders and backups (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const backupDir = mkdtempSync(join(tmpdir(), 'wasly-backups-'));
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

  const alerts = async () => (await kv.list(DEV_SMS_LOG_KEY)).map((x) => JSON.parse(x) as { phone: string; message: string }).filter((x) => x.message.includes('تنبيه النظام'));

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });
    await pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL, REDIS_URL: 'redis://unused:6379', JWT_ACCESS_SECRET: 'a'.repeat(32), SUPER_ADMIN_PHONE: '0910000000', FILES_DIR: filesDir, BACKUP_DIR: backupDir });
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
    rmSync(backupDir, { recursive: true, force: true });
  });

  it('texts the super admin when something goes wrong, once, and again when it recovers', async () => {
    const watch = app.get(MonitorService);
    const errors = app.get(ErrorsService);
    const now = new Date();
    writeFileSync(join(backupDir, 'wasly-20261208.dump'), 'x');

    // All well.
    let state = await watch.run(now);
    expect(Object.fromEntries(state.checks.map((c) => [c.key, c.state]))).toEqual({ errors: 'ok', orders: 'ok', loginSms: 'off', backup: 'ok', offsite: 'off', restore: 'off' });
    expect(await alerts()).toHaveLength(0);

    // 25 errors in a few minutes, and an order nobody took for half an hour.
    for (let i = 0; i < 25; i++) await errors.record('api', `boom ${i % 3}`);
    const seller = await login('0921000001', 'seller');
    const address = (await http().post('/api/seller/addresses').set('Authorization', seller.auth).send({ label: 'Shop', ...site('Dahra') }).expect(201)).body;
    const order = (
      await http()
        .post('/api/seller/orders')
        .set('Authorization', seller.auth)
        .send({ pickup: { addressId: address.id }, drop: { point: site('Ben Ashour') }, parcel: { size: 'shoebox' }, vehicle: 'motorbike', paymentMethod: 'cash', feePayer: 'seller', goodsAmount: lyd(20), recipient: { name: 'Sara', phone: '0925551234' } })
        .expect(201)
    ).body;
    await pool.query(`update orders set status = 'pending', no_driver_at = $2 where id = $1`, [order.id, new Date(now.getTime() - 30 * 60_000)]);

    state = await watch.run(now);
    const by = Object.fromEntries(state.checks.map((c) => [c.key, c]));
    expect(by.errors.state).toBe('problem');
    expect(by.errors.data.count).toBe(25);
    expect(by.orders.state).toBe('problem');
    expect(by.orders.data.count).toBe(1);
    let sent = await alerts();
    expect(sent).toHaveLength(1);
    expect(sent[0].phone).toBe('+218910000000');
    expect(sent[0].message).toContain('25 خطأ');
    expect(sent[0].message).toContain('1 طلب عالق');

    // Still wrong ten minutes later: no repeat until three hours have passed.
    const later = new Date(now.getTime() + 10 * 60_000);
    for (let i = 0; i < 25; i++) await errors.record('api', 'boom again', undefined, {}); // a fresh spike in the new buckets
    state = await watch.run(later);
    expect(state.checks.find((c) => c.key === 'orders')!.since).toBe(now.toISOString());
    expect(await alerts()).toHaveLength(1);

    // Fixed: the order is cancelled, the errors have stopped, but the backup is 30 hours old.
    await pool.query(`update orders set status = 'cancelled', cancelled_at = now() where id = $1`, [order.id]);
    const old = new Date(now.getTime() - 30 * 3600_000);
    utimesSync(join(backupDir, 'wasly-20261208.dump'), old, old);
    const fixed = new Date(now.getTime() + 60 * 60_000);
    state = await watch.run(fixed);
    expect(Object.fromEntries(state.checks.map((c) => [c.key, c.state]))).toMatchObject({ errors: 'ok', orders: 'ok', backup: 'problem' });
    sent = await alerts();
    expect(sent).toHaveLength(2);
    expect(sent[0].message).toContain('عادت الأخطاء');
    expect(sent[0].message).toContain('لا طلبات عالقة');
    expect(sent[0].message).toContain('آخر نسخة احتياطية قبل 31 ساعة');

    // Alerts can be switched off; the checks still run and show.
    const view = (await http().get('/api/admin/monitor').set('Authorization', admin.auth).expect(200)).body;
    expect(view.checks.find((c: { key: string }) => c.key === 'backup').state).toBe('problem');
    await http().put('/api/admin/monitor/settings').set('Authorization', admin.auth).send({ ...view.settings, smsAlerts: false }).expect(200);
    await watch.run(new Date(fixed.getTime() + 4 * 3600_000));
    expect(await alerts()).toHaveLength(2);
  });

  it('is for managers; only the super admin changes it', async () => {
    const seller = await login('0921000003', 'seller');
    expect((await http().get('/api/admin/monitor').set('Authorization', seller.auth)).status).toBe(403);
    const view = (await http().get('/api/admin/monitor').set('Authorization', admin.auth).expect(200)).body;
    await http().put('/api/admin/monitor/settings').set('Authorization', admin.auth).send({ ...view.settings, stuckMinutes: 1 }).expect(400);
  });
});
