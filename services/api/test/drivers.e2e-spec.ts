import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { CONTRACT_EDITION, DEFAULT_CONTRACT_AR, DRIVER_DOCUMENTS } from '@wasly/shared';
import { DriversService } from '../src/drivers/drivers.service';
import { DocumentExpiryService } from '../src/drivers/document-expiry.service';
import { tripoliToday } from '../src/common/tripoli-day';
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
    // Other staff read the file, but identity details stay with super admins and admins.
    await http().patch(`/api/admin/drivers/${driverId}`).set('Authorization', admin).send({ nationalId: '119900112233' }).expect(200);
    const seen = (await http().get(`/api/admin/drivers/${driverId}`).set('Authorization', support).expect(200)).body;
    expect(seen).toMatchObject({ name: 'Ali Salem', nationalId: null, licenceNumber: null, documents: [] });
    expect((await http().get(`/api/admin/drivers/${driverId}`).set('Authorization', admin).expect(200)).body.nationalId).toBe('119900112233');
    await http().patch(`/api/admin/drivers/${driverId}`).set('Authorization', support).send({ notes: 'x' }).expect(403);
    await http().patch(`/api/admin/drivers/${driverId}`).set('Authorization', admin).send({ nationalId: '' }).expect(200);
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
    expect(almost.body.missing).toEqual([DRIVER_DOCUMENTS[DRIVER_DOCUMENTS.length - 1], 'contract']);

    await http()
      .post(`/api/admin/drivers/${driverId}/documents`)
      .set('Authorization', admin)
      .field('kind', DRIVER_DOCUMENTS[DRIVER_DOCUMENTS.length - 1])
      .attach('photo', photo, 'd.jpg')
      .expect(201);
    expect((await http().post(`/api/admin/drivers/${driverId}/activate`).set('Authorization', admin).expect(422)).body.missing).toEqual(['contract']);

    // The contract: version 1 is the built-in draft; each change by the super admin is a new version.
    const draft = (await http().get('/api/admin/settings/contract').set('Authorization', support).expect(200)).body;
    expect(draft).toMatchObject({ version: 1 });
    expect(draft.textAr).toContain('عقد تقديم خدمات توصيل');
    await http().put('/api/admin/settings/contract').set('Authorization', support).send({ textAr: draft.textAr + '\nبند إضافي.' }).expect(403);
    const v2 = (await http().put('/api/admin/settings/contract').set('Authorization', admin).send({ textAr: draft.textAr + '\nبند إضافي.' }).expect(200)).body;
    expect(v2.version).toBe(2);

    // A signature drawn on a see-through canvas.
    const ink = (await sharp({ create: { width: 400, height: 150, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: Buffer.from('<svg width="400" height="150"><path d="M20 100 C80 20 140 140 380 40" stroke="#12160F" stroke-width="5" fill="none"/></svg>'), top: 0, left: 0 }])
      .png()
      .toBuffer()).toString('base64');
    const blank = (await sharp({ create: { width: 400, height: 150, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer()).toString('base64');
    const sign = (version: number, b64: string) =>
      http().post(`/api/admin/drivers/${driverId}/contract`).set('Authorization', admin).send({ version, signature: `data:image/png;base64,${b64}`, agreed: true });
    expect((await sign(2, blank).expect(422)).body.error).toBe('invalid_photo');
    expect((await sign(1, ink).expect(409)).body.error).toBe('contract_changed');
    await http().post(`/api/admin/drivers/${driverId}/contract`).set('Authorization', admin).send({ version: 2, signature: `data:image/png;base64,${ink}` }).expect(400);
    const signed = (await sign(2, ink).expect(200)).body;
    expect(signed.contract).toMatchObject({ signedVersion: 2, currentVersion: 2 });
    expect(signed.missing).toEqual([]);

    const active = await http().post(`/api/admin/drivers/${driverId}/activate`).set('Authorization', admin).expect(200);
    expect(active.body).toMatchObject({ status: 'active', missing: [] });
    expect(active.body.registeredAt).toBeTruthy();
    expect(active.body.documents).toHaveLength(DRIVER_DOCUMENTS.length);

    // Registered drivers no longer edit their request from the app.
    // The driver reads what they signed, as it was signed, even after the contract changes.
    await http().put('/api/admin/settings/contract').set('Authorization', admin).send({ textAr: draft.textAr + '\nنسخة ثالثة.' }).expect(200);
    const mine = (await http().get('/api/driver/contract').set('Authorization', driver).expect(200)).body;
    expect(mine).toMatchObject({ version: 2 });
    expect(mine.textAr).toContain('بند إضافي.');
    expect(mine.textAr).not.toContain('نسخة ثالثة.');
    const img = await http().get(mine.signatureUrl.replace(/^https?:\/\/[^/]+/, '')).buffer(true).expect(200);
    const corner = await sharp(img.body as Buffer).extract({ left: 0, top: 0, width: 4, height: 4 }).raw().toBuffer();
    expect(corner[0]).toBeGreaterThan(240); // white, not black
    const after = (await http().get(`/api/admin/drivers/${driverId}`).set('Authorization', admin).expect(200)).body;
    expect(after.contract).toMatchObject({ signedVersion: 2, currentVersion: 3 });
    expect(after.documents.map((p: { kind: string }) => p.kind)).not.toContain('signature');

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
    // The contract changed since they signed: they sign the new version when they come back to the office.
    expect((await http().post(`/api/admin/drivers/${driverId}/activate`).set('Authorization', admin).expect(422)).body.missing).toEqual(['contract']);
    const ink = (await sharp({ create: { width: 200, height: 80, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: Buffer.from('<svg width="200" height="80"><path d="M10 60 L190 20" stroke="#000" stroke-width="4"/></svg>'), top: 0, left: 0 }])
      .png()
      .toBuffer()).toString('base64');
    await http().post(`/api/admin/drivers/${driverId}/contract`).set('Authorization', admin).send({ version: 3, signature: `data:image/png;base64,${ink}`, agreed: true }).expect(200);
    const back = await http().post(`/api/admin/drivers/${driverId}/activate`).set('Authorization', admin).expect(200);
    expect(back.body).toMatchObject({ status: 'active', suspendedReason: null });
  });
  it('stops work until a driver signs the new contract, and moves everyone to a new edition once', async () => {
    const pool = new Pool({ connectionString: DATABASE_URL });
    const ink = (await sharp({ create: { width: 200, height: 80, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: Buffer.from('<svg width="200" height="80"><path d="M10 60 L190 20" stroke="#000" stroke-width="4"/></svg>'), top: 0, left: 0 }])
      .png()
      .toBuffer()).toString('base64');
    const online = () => http().put('/api/driver/online').set('Authorization', driver).send({ online: true });
    const work = async () => (await http().get('/api/driver/work').set('Authorization', driver).expect(200)).body;
    try {
      // Signed version 3: works.
      await online().expect(200);
      expect((await work()).contractNeeded).toBe(false);

      // A new version: no more work until it is signed at the office.
      const current = (await http().get('/api/admin/settings/contract').set('Authorization', admin).expect(200)).body;
      await http().put('/api/admin/settings/contract').set('Authorization', admin).send({ textAr: current.textAr + '\nنسخة رابعة.' }).expect(200);
      const blocked = await work();
      expect(blocked.contractNeeded).toBe(true);
      expect(blocked.online).toBe(false); // taken offline so the app shows why
      expect((await online().expect(403)).body.error).toBe('contract_needed');
      const listed = (await http().get('/api/admin/drivers?status=active').set('Authorization', admin).expect(200)).body as { id: string; contractSigned: boolean }[];
      expect(listed.find((d) => d.id === driverId)?.contractSigned).toBe(false);
      const view = (await http().get(`/api/admin/drivers/${driverId}`).set('Authorization', admin).expect(200)).body;
      expect(view.contract).toMatchObject({ signedVersion: 3, currentVersion: 4 });
      await http().post(`/api/admin/drivers/${driverId}/contract`).set('Authorization', admin).send({ version: 4, signature: `data:image/png;base64,${ink}`, agreed: true }).expect(200);
      await online().expect(200);

      // An install from before this edition: on start, the approved text becomes a new version, once.
      await pool.query(`update app_settings set value = value - 'edition' where key = 'driver_contract'`);
      const drivers = app.get(DriversService);
      await drivers.upgradeContractEdition();
      await drivers.upgradeContractEdition();
      const upgraded = (await http().get('/api/admin/settings/contract').set('Authorization', admin).expect(200)).body;
      expect(upgraded).toMatchObject({ version: 5, textAr: DEFAULT_CONTRACT_AR });
      expect((await pool.query(`select value->>'edition' as e from app_settings where key = 'driver_contract'`)).rows[0].e).toBe(String(CONTRACT_EDITION));
      expect(upgraded.textAr).toContain('أمانة في يده');
      expect(upgraded.textAr).not.toContain('12 شهرًا');
      expect((await online().expect(403)).body.error).toBe('contract_needed');
      await http().post(`/api/admin/drivers/${driverId}/contract`).set('Authorization', admin).send({ version: 5, signature: `data:image/png;base64,${ink}`, agreed: true }).expect(200);
      await online().expect(200);
    } finally {
      await pool.end();
    }
  });

  it('reminds drivers before documents end, and keeps them offline once the licence has ended', async () => {
    const noon = new Date(`${tripoliToday()}T10:00:00Z`); // 12:00 in Tripoli
    const today = tripoliToday(noon);
    const inDays = (n: number) => new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
    await http().patch(`/api/admin/drivers/${driverId}`).set('Authorization', admin).send({ licenceExpiresOn: 'tomorrow' }).expect(400);
    const set = await http()
      .patch(`/api/admin/drivers/${driverId}`)
      .set('Authorization', admin)
      .send({ licenceExpiresOn: inDays(7), idExpiresOn: inDays(200), vehiclePapersExpiresOn: inDays(20) })
      .expect(200);
    expect(set.body.expiring).toEqual([
      { doc: 'licence', expiresOn: inDays(7), daysLeft: 7 },
      { doc: 'vehicle_papers', expiresOn: inDays(20), daysLeft: 20 },
    ]);
    const listed = (await http().get('/api/admin/drivers').set('Authorization', admin).expect(200)).body as { id: string; expiring: unknown[] }[];
    expect(listed.find((d) => d.id === driverId)?.expiring).toHaveLength(2);

    const reminders = app.get(DocumentExpiryService);
    expect(await reminders.run(noon)).toEqual({ reminded: 1, offline: 0 }); // the licence, 7 days before
    expect(await reminders.run(noon)).toEqual({ reminded: 0, offline: 0 }); // once a day
    expect(await reminders.run(new Date(`${today}T04:00:00Z`))).toEqual({ reminded: 0, offline: 0 }); // not at 6 in the morning

    // Ended yesterday: taken offline, and can't come back online until the office enters the new date.
    await http().patch(`/api/admin/drivers/${driverId}`).set('Authorization', admin).send({ licenceExpiresOn: inDays(-1) }).expect(200);
    // Offline at once, even at night; the reminder itself waits for the morning.
    expect(await reminders.run(new Date(`${today}T04:00:00Z`))).toEqual({ reminded: 0, offline: 1 });
    expect(await reminders.run(noon)).toEqual({ reminded: 1, offline: 0 });
    const work = (await http().get('/api/driver/work').set('Authorization', driver).expect(200)).body;
    expect(work.online).toBe(false);
    const refused = await http().put('/api/driver/online').set('Authorization', driver).send({ online: true }).expect(403);
    expect(refused.body).toMatchObject({ error: 'document_expired', documents: ['licence'] });
    await http().patch(`/api/admin/drivers/${driverId}`).set('Authorization', admin).send({ licenceExpiresOn: inDays(365 * 5), vehiclePapersExpiresOn: '' }).expect(200);
    await http().put('/api/driver/online').set('Authorization', driver).send({ online: true }).expect(200);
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

    // Wasly's bank account and the cash point tick themselves once entered in the money settings.
    expect(byKey.bank_account).toMatchObject({ done: false, auto: true, phase: 'pilot' });
    expect(byKey.app_stores).toMatchObject({ done: false, auto: false, phase: 'launch' });
    const finance = (await http().get('/api/admin/settings/finance').set('Authorization', admin).expect(200)).body;
    await http()
      .put('/api/admin/settings/finance')
      .set('Authorization', admin)
      .send({ ...finance, bank: { bankName: 'Jumhouria', accountName: 'Wasly', accountNumber: '123456', iban: '' }, cashPoint: { address: 'Dahra', hours: '9–21' } })
      .expect(200);
    const after = (await http().get('/api/admin/setup').set('Authorization', admin).expect(200)).body;
    expect(after.filter((i: { key: string; done: boolean }) => ['bank_account', 'cash_point'].includes(i.key) && i.done)).toHaveLength(2);
  });
});
