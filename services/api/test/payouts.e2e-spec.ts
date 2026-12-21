import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { DEFAULT_FEATURE_SETTINGS, lyd } from '@wasly/shared';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DEV_SMS_LOG_KEY } from '../src/sms/sms-sender';
import { TRIPOLI_SITES } from '../src/pricing/tripoli-draft';
import { DispatchService } from '../src/dispatch/dispatch.service';
import { FinanceService } from '../src/money/finance.service';
import { signCurrentContract } from './contract-helper';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const site = (nameEn: string) => {
  const s = TRIPOLI_SITES.find((x) => x.nameEn === nameEn)!;
  return { lat: s.lat, lng: s.lng };
};

describeDb('bank payouts: the balance split, accounts, withdrawals and batches (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  let dispatch: DispatchService;
  let finance: FinanceService;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  type Who = { auth: string; id: string };
  let admin: Who;
  let shop: Who;
  let driver: Who;
  let addressId: string;
  let jpeg: Buffer;

  async function login(phone: string, appName: string): Promise<Who> {
    const e164 = `+218${phone.slice(1)}`;
    await kv.del(`otp:cooldown:${e164}`);
    await http().post('/api/auth/otp/request').send({ phone, app: appName }).expect(200);
    const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
    const code = entries.reverse().find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
    const res = await http().post('/api/auth/otp/verify').send({ phone, app: appName, code }).expect(200);
    if (appName === 'seller') await http().post('/api/me/terms').set('Authorization', `Bearer ${res.body.accessToken}`).send({ version: 1 }).expect(200);
    return { auth: `Bearer ${res.body.accessToken}`, id: res.body.user.id as string };
  }

  const step = (path: string, body: object = {}) => http().post(`/api/driver/job/${path}`).set('Authorization', driver.auth).send(body);
  async function photo(kind: string) {
    const res = await http().post('/api/photos').set('Authorization', driver.auth).field('kind', kind).attach('photo', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' }).expect(201);
    return res.body.id as string;
  }

  /** A cash order, delivered. */
  async function deliver(goods = lyd(100)) {
    const res = await http()
      .post('/api/seller/orders')
      .set('Authorization', shop.auth)
      .send({
        pickup: { addressId },
        drop: { point: site('Ben Ashour') },
        parcel: { size: 'shoebox' },
        vehicle: 'motorbike',
        paymentMethod: 'cash',
        feePayer: 'recipient',
        goodsAmount: goods,
        recipient: { name: 'Sara', phone: '0925551234' },
      });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    await dispatch.tick();
    const offer = (await http().get('/api/driver/work').set('Authorization', driver.auth).expect(200)).body.offer;
    await http().post(`/api/driver/offers/${offer.id}/accept`).set('Authorization', driver.auth).expect(200);
    await step('arrived').expect(200);
    await step('picked-up', { photoIds: [await photo('pickup')] }).expect(200);
    await step('arrived').expect(200);
    await step('delivered', { photoIds: [await photo('delivery')], cashConfirmed: true, code: res.body.deliveryCode ?? undefined }).expect(200);
    return res.body as { id: string; quote: { sellerReceives: number } };
  }

  async function switches(features: Record<string, unknown> = {}, numbers: Record<string, unknown> = {}) {
    await http()
      .put('/api/admin/settings/features')
      .set('Authorization', admin.auth)
      .send({
        switches: { ...DEFAULT_FEATURE_SETTINGS.switches, bankPayouts: { mode: 'chosen', chosen: [shop.id] }, ...features },
        numbers: { ...DEFAULT_FEATURE_SETTINGS.numbers, ...numbers },
      })
      .expect(200);
  }

  /** Every ledger transaction adds up to zero. */
  async function ledgerBalances() {
    const { rows } = await pool.query(`select tx_id, sum(amount)::int as s from ledger_entries group by tx_id having sum(amount) <> 0`);
    expect(rows).toEqual([]);
  }
  const money = async () => (await http().get('/api/seller/money').set('Authorization', shop.auth).expect(200)).body;

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });
    await pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL, REDIS_URL: 'redis://unused:6379', JWT_ACCESS_SECRET: 'a'.repeat(32), SUPER_ADMIN_PHONE: '0910000000', FILES_DIR: filesDir });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config, kv)] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    await pool.query(`insert into app_settings (key, value) values ('dispatch', '{"stopMaxMeters":0}')`);
    dispatch = app.get(DispatchService);
    finance = app.get(FinanceService);
    jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#808080' } }).jpeg().toBuffer();
    admin = await login('0910000000', 'admin');
    await http().post('/api/admin/zones/load-draft').set('Authorization', admin.auth).expect(201);
    shop = await login('0921500001', 'seller');
    addressId = (await http().post('/api/seller/addresses').set('Authorization', shop.auth).send({ label: 'Shop', ...site('Dahra') }).expect(201)).body.id;
    driver = await login('0911500001', 'driver');
    await pool.query(`update users set status = 'active', name = 'Ali' where id = $1`, [driver.id]);
    await signCurrentContract(pool, driver.id);
    await pool.query(`update driver_profiles set vehicle_type = 'motorbike' where user_id = $1`, [driver.id]);
    await http().put('/api/driver/online').set('Authorization', driver.auth).send({ online: true }).expect(200);
    await http().post('/api/driver/location').set('Authorization', driver.auth).send({ ...site('Dahra'), accuracy: 8 }).expect(204);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  it('splits the balance: with the driver until settled, then clearing until the claims hold ends', async () => {
    // Switched off: no split, as today.
    expect((await money()).split).toBeUndefined();
    await switches();
    const o = await deliver();
    const net = o.quote.sellerReceives;
    let split = (await money()).split;
    expect(split).toMatchObject({ withDriver: net, clearing: 0, available: 0, owed: 0, onTheWay: 0 });

    // The driver hands the cash in: now it waits out the claims hold.
    const held = (await http().get('/api/driver/money').set('Authorization', driver.auth).expect(200)).body.owed as number;
    await http().post(`/api/admin/money/drivers/${driver.id}/settle`).set('Authorization', admin.auth).send({ amount: held }).expect(200);
    split = (await money()).split;
    expect(split).toMatchObject({ withDriver: 0, clearing: net, available: 0 });

    // A day later it is available.
    expect(await finance.sellerSplit(shop.id, undefined, new Date(Date.now() + 25 * 3600_000))).toMatchObject({ clearing: 0, available: net });
    await switches({}, { claimsHoldHours: 0 });
    expect((await money()).split.available).toBe(net);
    await ledgerBalances();
  });

  it('takes a shop bank account only with a right IBAN, the password and the text code, then holds it', async () => {
    // A test IBAN with right check digits.
    const IBAN = 'LY83002048000020100120361';
    // The shop chooses a password first; that signs it in again.
    const set = await http().post('/api/auth/password').set('Authorization', shop.auth).send({ password: 'shop-tripoli-1' }).expect(200);
    shop = { auth: `Bearer ${set.body.accessToken}`, id: shop.id };

    const codeFor = async () => {
      await kv.del(`otp:cooldown:+218921500001`);
      await http().post('/api/seller/bank-account/code').set('Authorization', shop.auth).expect(200);
      const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
      // Newest first.
      return entries.find((e: { phone: string; message: string }) => e.phone === '+218921500001' && /\d{6}/.test(e.message)).message.match(/(\d{6})/)[1] as string;
    };
    const put = (body: object) => http().put('/api/seller/bank-account').set('Authorization', shop.auth).send(body);

    // A wrong IBAN (one digit changed) is refused before anything else.
    expect((await put({ iban: 'LY83002048000020100120362', holderName: 'Salem Shop', password: 'shop-tripoli-1', code: '123456' }).expect(400)).body.error).toBeTruthy();
    // The wrong password, or the wrong code, is refused.
    let code = await codeFor();
    expect((await put({ iban: IBAN, holderName: 'Salem Shop', password: 'nope-nope-1', code }).expect(401)).body.error).toBe('wrong_password');
    expect((await put({ iban: IBAN, holderName: 'Salem Shop', password: 'shop-tripoli-1', code: '000000' }).expect(401)).body.error).toBe('invalid_code');

    code = await codeFor();
    const okRes = await put({ iban: 'ly83 0020 4800 0020 1001 2036 1', holderName: 'Salem Shop', password: 'shop-tripoli-1', code });
    expect(okRes.status, JSON.stringify(okRes.body)).toBe(200);
    const acc = okRes.body;
    expect(acc).toMatchObject({ iban: IBAN, bankCode: '002', status: 'name_check', usable: false });
    expect(new Date(acc.holdUntil).getTime() - Date.now()).toBeGreaterThan(47 * 3600_000);

    // The shop is told by text, with only the last four digits.
    const texts = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e)).filter((e: { phone: string }) => e.phone === '+218921500001');
    expect(texts.some((e: { message: string }) => e.message.includes('0361') && !e.message.includes(IBAN))).toBe(true);

    // Verified by finance, it is still not usable until the hold ends.
    const reviewed = (await http().post(`/api/admin/money/bank-accounts/${acc.id}/review`).set('Authorization', admin.auth).send({ status: 'verified' }).expect(200)).body;
    expect(reviewed).toMatchObject({ status: 'verified', usable: false });
    await pool.query(`update seller_bank_accounts set hold_until = now() - interval '1 minute' where id = $1`, [acc.id]);
    expect((await http().get('/api/seller/bank-account').set('Authorization', shop.auth).expect(200)).body.account.usable).toBe(true);

    // An office change replaces it, starts a new hold, and is in the audit log with the last four digits only.
    const IBAN2 = 'LY38021001000000123456789';
    const office = await http().put(`/api/admin/money/sellers/${shop.id}/bank-account`).set('Authorization', admin.auth).send({ iban: IBAN2, holderName: 'Salem Shop' });
    expect(office.status, JSON.stringify(office.body)).toBe(200);
    expect(office.body).toMatchObject({ status: 'name_check', usable: false });
    const history = (await http().get(`/api/admin/money/sellers/${shop.id}/bank-accounts`).set('Authorization', admin.auth).expect(200)).body;
    expect(history).toHaveLength(2);
    expect(history[1].replacedAt).toBeTruthy();
    const { rows } = await pool.query(`select action, data from audit_log where target_id = $1 and action like 'money.bank_account%' order by created_at`, [shop.id]);
    expect(rows.map((r) => r.action)).toEqual(['money.bank_account_set', 'money.bank_account_review', 'money.bank_account_set_by_office']);
    expect(JSON.stringify(rows)).not.toContain(IBAN2);
  });

  it('moves the money at the request, never twice, and needs a second person (and the super admin for big amounts)', async () => {
    await pool.query(`insert into users (phone, name, role) values ('+218910000061', 'Fatma', 'finance'), ('+218910000062', 'Omar', 'finance')`);
    const fatma = await login('0910000061', 'admin');
    const omar = await login('0910000062', 'admin');
    // The office account from the last test: verified and past its hold.
    await pool.query(`update seller_bank_accounts set status = 'verified', hold_until = now() - interval '1 minute' where seller_id = $1 and replaced_at is null`, [shop.id]);
    await switches({}, { claimsHoldHours: 0, secondApprovalAbove: lyd(1000), autoApproveSmall: false });

    // Two big orders, their cash handed in.
    for (let i = 0; i < 2; i++) {
      await deliver(lyd(1400));
      const held = (await http().get('/api/driver/money').set('Authorization', driver.auth).expect(200)).body.owed as number;
      await http().post(`/api/admin/money/drivers/${driver.id}/settle`).set('Authorization', admin.auth).send({ amount: held }).expect(200);
    }
    const before = await money();
    const all = before.bankPayout.available as number;
    expect(all).toBe(before.split.available);
    expect(all).toBeGreaterThan(lyd(2000));

    // Two requests at once for more than half each: only one goes through.
    const ask = Math.ceil(all * 0.6);
    const withdraw = (amount: number) => http().post('/api/seller/money/withdraw').set('Authorization', shop.auth).send({ channel: 'bank', amount });
    const [a, b] = await Promise.all([withdraw(ask), withdraw(ask)]);
    expect([a.status, b.status].sort()).toEqual([200, 422]);
    expect((a.status === 422 ? a : b).body.error).toBe('amount_too_high');
    const after = await money();
    expect(after.split.onTheWay).toBe(ask);
    expect(after.bankPayout.available).toBe(all - ask);
    expect(after.bankPayout.payouts[0]).toMatchObject({ amount: ask, status: 'requested', channel: 'bank', account: '6789' });
    const id = after.bankPayout.payouts[0].id as string;

    const act = (who: { auth: string }, verb: string, body: object = {}) => http().post(`/api/admin/money/bank-payouts/${id}/${verb}`).set('Authorization', who.auth).send(body);
    // Approving before anyone prepared it is out of order; the preparer can't approve their own.
    expect((await act(fatma, 'approve').expect(409)).body.error).toBe('wrong_step');
    await act(fatma, 'prepare').expect(200);
    expect((await act(fatma, 'approve').expect(403)).body.error).toBe('self_approval');
    // Above the limit: Omar's approval is not enough, and a second finance person can't stand in for the super admin.
    const half = (await act(omar, 'approve').expect(200)).body;
    expect(half).toMatchObject({ status: 'requested', needsSecond: true });
    expect((await act(omar, 'approve').expect(403)).body.error).toBe('self_approval');
    const done = (await act(admin, 'approve').expect(200)).body;
    expect(done).toMatchObject({ status: 'approved', needsSecond: false });

    const queue = (await http().get('/api/admin/money/bank-payouts?status=approved').set('Authorization', fatma.auth).expect(200)).body;
    expect(queue.map((q: { id: string }) => q.id)).toEqual([id]);
    await ledgerBalances();
  });

  it('puts a rejected payout back into the balance, and texts the shop', async () => {
    const before = await money();
    const r = await http().post('/api/seller/money/withdraw').set('Authorization', shop.auth).send({ channel: 'bank', amount: lyd(50) }).expect(200);
    const id = r.body.bankPayout.payouts[0].id as string;
    expect(r.body.bankPayout.available).toBe(before.bankPayout.available - lyd(50));
    await http().post(`/api/admin/money/bank-payouts/${id}/reject`).set('Authorization', admin.auth).send({ note: 'الاسم لا يطابق' }).expect(200);
    const after = await money();
    expect(after.bankPayout.available).toBe(before.bankPayout.available);
    expect(after.split.onTheWay).toBe(before.split.onTheWay);
    expect(after.bankPayout.payouts[0]).toMatchObject({ id, status: 'rejected', note: 'الاسم لا يطابق' });
    // Too late to reject twice.
    await http().post(`/api/admin/money/bank-payouts/${id}/reject`).set('Authorization', admin.auth).send({ note: 'again' }).expect(409);
    await ledgerBalances();
  });
});
