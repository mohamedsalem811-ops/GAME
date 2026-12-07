import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { DRIVER_DOCUMENTS } from '@wasly/shared';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DEV_SMS_LOG_KEY } from '../src/sms/sms-sender';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

describeDb('drivers: joining and office registration (e2e)', () => {
  let app: INestApplication;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  let admin: string;
  let support: string;
  let driver: string;
  let driverId: string;
  let photo: Buffer;

  async function login(phone: string, appName: string) {
    const e164 = `+218${phone.slice(1)}`;
    await kv.del(`otp:cooldown:${e164}`);
    await http().post('/api/auth/otp/request').send({ phone, app: appName }).expect(200);
    const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
    const code = entries.find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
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
      FILES_DIR: filesDir,
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config, kv)] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    admin = `Bearer ${(await login('0910000000', 'admin')).body.accessToken}`;
    await http().post('/api/admin/staff').set('Authorization', admin).send({ phone: '0956666666', role: 'support' }).expect(201);
    support = `Bearer ${(await login('0956666666', 'admin')).body.accessToken}`;
    const d = await login('0937777777', 'driver');
    driver = `Bearer ${d.body.accessToken}`;
    driverId = d.body.user.id;
    photo = await sharp({ create: { width: 800, height: 600, channels: 3, background: '#888' } }).jpeg().toBuffer();
  });

  afterAll(async () => {
    await app?.close();
    rmSync(filesDir, { recursive: true, force: true });
  });

  it('shows a new driver the office to visit, once the super admin sets it', async () => {
    await http()
      .put('/api/admin/settings/office')
      .set('Authorization', support)
      .send({ address: 'x', hours: 'y' })
      .expect(403);
    await http()
      .put('/api/admin/settings/office')
      .set('Authorization', admin)
      .send({ address: 'Dahra, Omar Mukhtar St, 2nd floor', hours: 'Sun–Thu 9:00–16:00', phone: '0910000000', mapUrl: '' })
      .expect(200);
    const me = await http().get('/api/driver/me').set('Authorization', driver).expect(200);
    expect(me.body).toMatchObject({ status: 'pending', joinRequested: false, office: { hours: 'Sun–Thu 9:00–16:00' } });
  });

  it('takes the request to join from the app', async () => {
    await http().put('/api/driver/join').set('Authorization', driver).send({ name: 'A', vehicleType: 'motorbike' }).expect(400);
    const me = await http().put('/api/driver/join').set('Authorization', driver).send({ name: 'Ali Salem', vehicleType: 'motorbike' }).expect(200);
    expect(me.body).toMatchObject({ status: 'pending', name: 'Ali Salem', vehicleType: 'motorbike', joinRequested: true });
    const list = await http().get('/api/admin/drivers?status=pending').set('Authorization', support).expect(200);
    expect(list.body).toEqual([expect.objectContaining({ id: driverId, name: 'Ali Salem', plate: null })]);
    // Identity details stay with super admins and admins.
    await http().get(`/api/admin/drivers/${driverId}`).set('Authorization', support).expect(403);
  });

  it('registers the driver at the office: activation waits for every detail and document', async () => {
    const early = await http().post(`/api/admin/drivers/${driverId}/activate`).set('Authorization', admin).expect(422);
    expect(early.body.error).toBe('driver_incomplete');
    expect(early.body.missing).toEqual(expect.arrayContaining(['plate', 'nationalId', 'licenceNumber', ...DRIVER_DOCUMENTS]));

    await http()
      .patch(`/api/admin/drivers/${driverId}`)
      .set('Authorization', admin)
      .send({ plate: '5-123456', vehicleModel: 'Honda 125', nationalId: '119900112233', licenceNumber: 'L-44521' })
      .expect(200);
    for (const kind of DRIVER_DOCUMENTS.slice(0, -1)) {
      await http().post(`/api/admin/drivers/${driverId}/documents`).set('Authorization', admin).field('kind', kind).attach('photo', photo, 'd.jpg').expect(201);
    }
    await http().post(`/api/admin/drivers/${driverId}/documents`).set('Authorization', admin).field('kind', 'parcel').attach('photo', photo, 'd.jpg').expect(400);
    await http().post(`/api/admin/drivers/${driverId}/documents`).set('Authorization', support).field('kind', 'licence').attach('photo', photo, 'd.jpg').expect(403);
    const almost = await http().post(`/api/admin/drivers/${driverId}/activate`).set('Authorization', admin).expect(422);
    expect(almost.body.missing).toEqual([DRIVER_DOCUMENTS[DRIVER_DOCUMENTS.length - 1]]);

    await http()
      .post(`/api/admin/drivers/${driverId}/documents`)
      .set('Authorization', admin)
      .field('kind', DRIVER_DOCUMENTS[DRIVER_DOCUMENTS.length - 1])
      .attach('photo', photo, 'd.jpg')
      .expect(201);
    const active = await http().post(`/api/admin/drivers/${driverId}/activate`).set('Authorization', admin).expect(200);
    expect(active.body).toMatchObject({ status: 'active', missing: [] });
    expect(active.body.registeredAt).toBeTruthy();
    expect(active.body.documents).toHaveLength(DRIVER_DOCUMENTS.length);

    // Registered drivers no longer edit their request from the app.
    const late = await http().put('/api/driver/join').set('Authorization', driver).send({ name: 'Ali S', vehicleType: 'car' }).expect(409);
    expect(late.body.error).toBe('already_registered');
  });

  it('suspends with a reason, which the driver sees after signing in again, and stops their work', async () => {
    await http().post(`/api/admin/drivers/${driverId}/suspend`).set('Authorization', admin).send({ reason: 'Late cash settlement' }).expect(200);
    const me = await http().get('/api/driver/me').set('Authorization', driver).expect(200);
    expect(me.body).toMatchObject({ status: 'suspended', suspendedReason: 'Late cash settlement' });
    // They can still sign in to read the reason, but cannot take work photos.
    const again = await login('0937777777', 'driver');
    expect(again.body.user.status).toBe('suspended');
    await http().post('/api/photos').set('Authorization', driver).field('kind', 'pickup').attach('photo', photo, 'p.jpg').expect(403);
    const back = await http().post(`/api/admin/drivers/${driverId}/activate`).set('Authorization', admin).expect(200);
    expect(back.body).toMatchObject({ status: 'active', suspendedReason: null });
  });
  it("keeps the super admin's setup list: automatic checks and items marked by hand", async () => {
    await http().get('/api/admin/setup').set('Authorization', support).expect(403);
    const list = await http().get('/api/admin/setup').set('Authorization', admin).expect(200);
    const byKey = Object.fromEntries(list.body.map((i: { key: string }) => [i.key, i]));
    expect(byKey.office).toMatchObject({ done: true, auto: true }); // set in the first test
    expect(byKey.google_maps).toMatchObject({ done: false, auto: true });
    expect(byKey.zones_prices).toMatchObject({ done: false, auto: false });

    await http().put('/api/admin/setup/login_sms').set('Authorization', admin).send({ done: false }).expect(200);
    await http().put('/api/admin/settings/login-sms').set('Authorization', admin).send({ enabled: false }).expect(200);
    const off = await http().get('/api/admin/setup').set('Authorization', admin).expect(200);
    expect(off.body.find((i: { key: string }) => i.key === 'login_sms').done).toBe(false);

    const marked = await http().put('/api/admin/setup/zones_prices').set('Authorization', admin).send({ done: true }).expect(200);
    const zp = marked.body.find((i: { key: string }) => i.key === 'zones_prices');
    expect(zp.done).toBe(true);
    expect(zp.doneAt).toBeTruthy();
    const undone = await http().put('/api/admin/setup/zones_prices').set('Authorization', admin).send({ done: false }).expect(200);
    expect(undone.body.find((i: { key: string }) => i.key === 'zones_prices').done).toBe(false);
    await http().put('/api/admin/setup/nope').set('Authorization', admin).send({ done: true }).expect(400);
  });
});
