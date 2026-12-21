import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lyd } from '@wasly/shared';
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

describeDb('terms: lawyer blanks and seller acceptance (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  type Who = { auth: string; id: string };
  let admin: Who;

  /** Signs in without accepting the terms: that is what this file tests. */
  async function login(phone: string, appName: string): Promise<Who> {
    const e164 = `+218${phone.slice(1)}`;
    await kv.del(`otp:cooldown:${e164}`);
    await http().post('/api/auth/otp/request').send({ phone, app: appName }).expect(200);
    const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
    const code = entries.find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
    const res = await http().post('/api/auth/otp/verify').send({ phone, app: appName, code }).expect(200);
    return { auth: `Bearer ${res.body.accessToken}`, id: res.body.user.id as string };
  }

  async function place(seller: Who) {
    const address = (await http().post('/api/seller/addresses').set('Authorization', seller.auth).send({ label: 'Shop', ...site('Dahra') }).expect(201)).body;
    return http()
      .post('/api/seller/orders')
      .set('Authorization', seller.auth)
      .send({ pickup: { addressId: address.id }, drop: { point: site('Ben Ashour') }, parcel: { size: 'shoebox' }, vehicle: 'motorbike', paymentMethod: 'cash', feePayer: 'seller', goodsAmount: lyd(20), recipient: { name: 'Sara', phone: '0925551234' } });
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

  it('shows the blanks until the lawyer fills them, and only the super admin edits them', async () => {
    const before = (await http().get('/api/public/privacy').expect(200)).body;
    expect(before.legal).toEqual({ compensationCap: null, recordsYears: null, termsVersion: 1, clauses: { fragile: null, tryAtDoor: null } });

    const staffPhone = '0910000077';
    await pool.query(`insert into users (phone, name, role) values ('+218910000077', 'Desk', 'admin')`);
    const staff = await login(staffPhone, 'admin');
    expect((await http().get('/api/admin/settings/legal').set('Authorization', staff.auth).expect(200)).body.compensationCap).toBeNull();
    await http().put('/api/admin/settings/legal').set('Authorization', staff.auth).send({ compensationCap: lyd(500), recordsYears: 10, termsVersion: 1 }).expect(403);

    await http().put('/api/admin/settings/legal').set('Authorization', admin.auth).send({ compensationCap: lyd(500), recordsYears: 10, termsVersion: 1 }).expect(200);
    const after = (await http().get('/api/public/privacy').expect(200)).body;
    expect(after.legal).toEqual({ compensationCap: lyd(500), recordsYears: 10, termsVersion: 1, clauses: { fragile: null, tryAtDoor: null } });
    // The lawyer's clauses for the newer services: shown once written in both languages.
    const fragile = { ar: 'على التاجر تغليف الطرد القابل للكسر.', en: 'The seller packs a fragile parcel.' };
    await http().put('/api/admin/settings/legal').set('Authorization', admin.auth).send({ compensationCap: lyd(500), recordsYears: 10, termsVersion: 1, clauses: { fragile, tryAtDoor: null } }).expect(200);
    expect((await http().get('/api/public/privacy').expect(200)).body.legal.clauses).toEqual({ fragile, tryAtDoor: null });
    await http().put('/api/admin/settings/legal').set('Authorization', admin.auth).send({ compensationCap: lyd(500), recordsYears: 10, termsVersion: 1, clauses: { fragile: { ar: 'x', en: '' }, tryAtDoor: null } }).expect(400);
    // Wrong values are refused.
    await http().put('/api/admin/settings/legal').set('Authorization', admin.auth).send({ compensationCap: -1, recordsYears: 10, termsVersion: 1 }).expect(400);
  });

  it('places no order before the seller accepts the terms, and asks again when the terms change', async () => {
    const seller = await login('0921000001', 'seller');
    expect((await http().get('/api/me/terms').set('Authorization', seller.auth).expect(200)).body).toMatchObject({ version: 1, acceptedVersion: null, needed: true });
    const refused = await place(seller);
    expect(refused.status).toBe(403);
    expect(refused.body.error).toBe('terms_needed');

    // Accepting a version the app did not show is refused.
    await http().post('/api/me/terms').set('Authorization', seller.auth).send({ version: 7 }).expect(409);
    const ok = (await http().post('/api/me/terms').set('Authorization', seller.auth).send({ version: 1 }).expect(200)).body;
    expect(ok).toMatchObject({ version: 1, acceptedVersion: 1, needed: false });
    expect(ok.acceptedAt).toBeTruthy();
    expect((await place(seller)).status).toBe(201);
    const audit = await pool.query(`select data from audit_log where actor_id = $1 and action = 'terms.accepted'`, [seller.id]);
    expect(audit.rows[0].data).toEqual({ version: 1 });

    // The lawyer changed the terms: everyone accepts again.
    await http().put('/api/admin/settings/legal').set('Authorization', admin.auth).send({ compensationCap: lyd(500), recordsYears: 10, termsVersion: 2 }).expect(200);
    expect((await place(seller)).body.error).toBe('terms_needed');
    // The version never goes back down.
    expect((await http().put('/api/admin/settings/legal').set('Authorization', admin.auth).send({ compensationCap: lyd(500), recordsYears: 10, termsVersion: 1 }).expect(200)).body.termsVersion).toBe(2);
    await http().post('/api/me/terms').set('Authorization', seller.auth).send({ version: 2 }).expect(200);
    expect((await place(seller)).status).toBe(201);

    // Drivers don't use this: their contract is signed at the office.
    await http().get('/api/me/terms').set('Authorization', admin.auth).expect(403);
  });
});
