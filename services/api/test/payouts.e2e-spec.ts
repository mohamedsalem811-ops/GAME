import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import ExcelJS from 'exceljs';
import { DEFAULT_FEATURE_SETTINGS, lyd } from '@wasly/shared';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DEV_SMS_LOG_KEY } from '../src/sms/sms-sender';
import { TRIPOLI_SITES } from '../src/pricing/tripoli-draft';
import { DispatchService } from '../src/dispatch/dispatch.service';
import { FinanceService } from '../src/money/finance.service';
import { PayoutsService, tripoliWeek } from '../src/money/payouts.service';
import { PayoutBatchesService, cutoffOn } from '../src/money/payout-batches.service';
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
  let fatma: Who;
  let omar: Who;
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
    fatma = await login('0910000061', 'admin');
    omar = await login('0910000062', 'admin');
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
    // The week's free transfer is used, so the next one shows its fee.
    expect(after.bankPayout).toMatchObject({ available: all - ask - lyd(1), fee: lyd(1), freeLeft: 0 });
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
    // The second transfer this week: its fee comes off too.
    expect(r.body.bankPayout.payouts[0]).toMatchObject({ amount: lyd(50), fee: lyd(1) });
    expect(r.body.bankPayout.available).toBe(before.bankPayout.available - lyd(50) - lyd(1));
    await http().post(`/api/admin/money/bank-payouts/${id}/reject`).set('Authorization', admin.auth).send({ note: 'الاسم لا يطابق' }).expect(200);
    const after = await money();
    expect(after.bankPayout.available).toBe(before.bankPayout.available);
    expect(after.split.onTheWay).toBe(before.split.onTheWay);
    expect(after.bankPayout.payouts[0]).toMatchObject({ id, status: 'rejected', note: 'الاسم لا يطابق' });
    // Too late to reject twice.
    await http().post(`/api/admin/money/bank-payouts/${id}/reject`).set('Authorization', admin.auth).send({ note: 'again' }).expect(409);
    await ledgerBalances();
  });

  it('closes the approved payouts into a batch at the cut-off, writes the bank file, and moves the books when sent', async () => {
    const batches = app.get(PayoutBatchesService);
    // Before noon in Tripoli nothing closes; the one approved payout waits.
    const noon = cutoffOn(new Date(), '12:00');
    expect(await batches.autoClose(new Date(noon.getTime() - 60_000))).toBeNull();
    await kv.del('payout-batch:lock');
    const approved = (await http().get('/api/admin/money/bank-payouts?status=approved').set('Authorization', admin.auth).expect(200)).body;
    expect(approved).toHaveLength(1);
    // Approved before tomorrow's noon: it closes then.
    const b = await batches.autoClose(new Date(noon.getTime() + 24 * 3600_000));
    expect(b).toMatchObject({ status: 'closed', count: 1, total: approved[0].amount });
    expect(b!.payouts[0]).toMatchObject({ id: approved[0].id, status: 'in_batch', iban: 'LY38021001000000123456789', holderName: 'Salem Shop' });
    // Wasly's bank holds nothing in the books yet (all cash went to the desk): deposit the whole total first.
    expect(b!.bankBalance).toBe(0);
    expect(b!.depositFirst).toBe(b!.total);
    expect(b!.deskCash).toBeGreaterThanOrEqual(b!.total);

    const file = await http().get(`/api/admin/money/batches/${b!.id}/file`).set('Authorization', admin.auth).expect(200);
    expect(file.headers['content-type']).toContain('text/csv');
    const lines = file.text.trim().split('\r\n');
    expect(lines[0]).toBe('IBAN,Name,Amount,Reference');
    const sum = lines.slice(1).reduce((n, l) => n + Math.round(Number(l.split(',')[2]) * 1000), 0);
    expect(sum).toBe(b!.total);
    expect(lines[1]).toContain(b!.payouts[0].reference);

    // Nothing more to close now.
    await http().post('/api/admin/money/batches/close').set('Authorization', admin.auth).expect(422);
    const pendingBefore = (await money()).split.onTheWay as number;
    const sent = (await http().post(`/api/admin/money/batches/${b!.id}/sent`).set('Authorization', admin.auth).send({ bankRef: 'BULK-0001' }).expect(200)).body;
    expect(sent).toMatchObject({ status: 'sent', bankRef: 'BULK-0001', bankBalance: -b!.total });
    expect(sent.payouts[0].status).toBe('sent');
    expect((await money()).split.onTheWay).toBe(pendingBefore - b!.total);
    await http().post(`/api/admin/money/batches/${b!.id}/sent`).set('Authorization', admin.auth).send({ bankRef: 'again' }).expect(409);
    await ledgerBalances();
  });

  it('matches a bank statement: the batch, a customer transfer, and leaves the rest; a repeat upload counts nothing twice', async () => {
    const batch = (await http().get('/api/admin/money/batches').set('Authorization', admin.auth).expect(200)).body[0];
    const transfer = await http()
      .post('/api/seller/orders')
      .set('Authorization', shop.auth)
      .send({
        pickup: { addressId },
        drop: { point: site('Ben Ashour') },
        parcel: { size: 'shoebox' },
        vehicle: 'motorbike',
        paymentMethod: 'transfer',
        feePayer: 'recipient',
        goodsAmount: lyd(80),
        recipient: { name: 'Huda', phone: '0925559876' },
      })
      .expect(201);
    const pays = transfer.body.quote.recipientPays as number;
    const d = (n: number) => (n / 1000).toFixed(3);
    const csv = [
      'Date,Details,Ref,Credit,Debit',
      `2026-12-21,Bulk payout,BULK-0001,,"${Number(d(batch.total)).toLocaleString('en-US', { minimumFractionDigits: 3 })}"`,
      `2026-12-21,"Transfer ${transfer.body.code} Huda",,${d(pays)},`,
      '2026-12-21,Bank charges,,,2.500',
    ].join('\r\n');
    const mapping = { name: 'Test Bank', headerRow: 1, date: 'Date', description: 'Details', reference: 'Ref', credit: 'Credit', debit: 'Debit' };
    const up = (file: Buffer, name: string, fields: Record<string, string>) => {
      let r = http().post('/api/admin/money/statements').set('Authorization', admin.auth).attach('file', file, name);
      for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
      return r;
    };
    const first = await up(Buffer.from(csv), 'statement.csv', { mapping: JSON.stringify(mapping) });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body).toMatchObject({ lines: 3, repeated: 0, payouts: 1, transfers: 1, unmatched: 1 });

    // The batch's payout is paid, the transfer confirmed, and bank charges wait on the unmatched list.
    expect((await money()).bankPayout.payouts.find((p: { status: string }) => p.status === 'paid')).toBeTruthy();
    const { rows } = await pool.query(`select transfer_confirmed_at from orders where id = $1`, [transfer.body.id]);
    expect(rows[0].transfer_confirmed_at).toBeTruthy();
    const open = (await http().get('/api/admin/money/statements/lines').set('Authorization', admin.auth).expect(200)).body;
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ amount: -2500, why: 'no_reference', match: null });

    // The same file again, by the kept mapping: nothing new.
    const again = await up(Buffer.from(csv), 'statement.csv', { bank: 'Test Bank' }).expect(201);
    expect(again.body).toMatchObject({ lines: 0, repeated: 3, payouts: 0, transfers: 0 });
    await ledgerBalances();

    // An Excel statement in the same layout reads the same way.
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sheet1');
    ws.addRow(['Date', 'Details', 'Ref', 'Credit', 'Debit']);
    ws.addRow([new Date('2026-12-22T00:00:00Z'), 'Card fee', '', null, 1.25]);
    const xlsx = Buffer.from(await wb.xlsx.writeBuffer());
    expect((await up(xlsx, 'statement.xlsx', { bank: 'Test Bank' }).expect(201)).body).toMatchObject({ lines: 1, unmatched: 1 });

    // Finance clears the charges by hand.
    const charges = (await http().get('/api/admin/money/statements/lines').set('Authorization', admin.auth).expect(200)).body;
    for (const l of charges) await http().post(`/api/admin/money/statements/lines/${l.id}`).set('Authorization', admin.auth).send({ action: 'other', note: 'Bank charges' }).expect(200);
    expect((await http().get('/api/admin/money/statements/lines').set('Authorization', admin.auth).expect(200)).body).toEqual([]);
  });

  it('puts a payout the bank sent back into the balance, texts the shop and stops its account until checked', async () => {
    const paid = (await money()).bankPayout.payouts.find((p: { status: string }) => p.status === 'paid');
    const before = await money();
    const ref = (await http().get(`/api/admin/money/batches`).set('Authorization', admin.auth)).body[0];
    const batch = (await http().get(`/api/admin/money/batches/${ref.id}`).set('Authorization', admin.auth).expect(200)).body;
    const wp = batch.payouts.find((p: { id: string }) => p.id === paid.id).reference as string;
    const csv = `Date,Details,Ref,Credit,Debit\r\n2026-12-23,Returned ${wp} account closed,,${(paid.amount / 1000).toFixed(3)},\r\n`;
    const r = await http().post('/api/admin/money/statements').set('Authorization', admin.auth).attach('file', Buffer.from(csv), 'ret.csv').field('bank', 'Test Bank').expect(201);
    expect(r.body).toMatchObject({ lines: 1, unmatched: 1 });
    const line = (await http().get('/api/admin/money/statements/lines').set('Authorization', admin.auth).expect(200)).body[0];
    expect(line.why).toBe('looks_returned');

    const done = await http().post(`/api/admin/money/statements/lines/${line.id}`).set('Authorization', admin.auth).send({ action: 'returned', payoutRef: wp }).expect(200);
    expect(done.body).toMatchObject({ match: 'returned', matchLabel: wp });
    const after = await money();
    expect(after.split.available - before.split.available).toBe(paid.amount + (paid.fee ?? 0));
    expect(after.bankPayout.payouts.find((p: { id: string }) => p.id === paid.id).status).toBe('returned');
    expect(after.bankPayout.account).toMatchObject({ status: 'on_hold', usable: false });
    const texts = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e)).filter((e: { phone: string }) => e.phone === '+218921500001');
    expect(texts[0].message).toContain('رجع تحويل');
    // No bank payout while the account is stopped.
    expect((await http().post('/api/seller/money/withdraw').set('Authorization', shop.auth).send({ channel: 'bank', amount: lyd(20) }).expect(422)).body.error).toBe('account_on_hold');
    await ledgerBalances();
  });

  it('flags a new shop\'s first payout and an unusual amount, keeps them from approving themselves, and charges past the free transfers', async () => {
    // Finance checked the account again after the return.
    const acc = (await money()).bankPayout.account;
    await http().post(`/api/admin/money/bank-accounts/${acc.id}/review`).set('Authorization', admin.auth).send({ status: 'verified' }).expect(200);
    // Small payouts would approve themselves, if nothing needed a look.
    await switches({}, { claimsHoldHours: 0, autoApproveSmall: true, autoApproveBelow: lyd(1000), unusualPayoutFactor: 3 });
    const ask = async (amount: number) =>
      (await http().post('/api/seller/money/withdraw').set('Authorization', shop.auth).send({ channel: 'bank', amount }).expect(200)).body.bankPayout;

    // Nothing paid out yet and the shop joined today: a person looks. This week's free transfer is used.
    expect((await money()).bankPayout).toMatchObject({ freeLeft: 1, fee: 0 });
    let bp = await ask(lyd(20));
    expect(bp.payouts[0]).toMatchObject({ amount: lyd(20), fee: 0, status: 'requested', flags: ['new_shop'] });
    expect(bp).toMatchObject({ freeLeft: 0, fee: lyd(1) });
    const first = bp.payouts[0].id as string;
    await http().post(`/api/admin/money/bank-payouts/${first}/prepare`).set('Authorization', admin.auth).expect(200);
    await http().post(`/api/admin/money/bank-payouts/${first}/approve`).set('Authorization', fatma.auth).expect(200);

    // The second this week pays the fee; a small usual amount approves itself.
    bp = await ask(lyd(30));
    expect(bp.payouts[0]).toMatchObject({ amount: lyd(30), fee: lyd(1), status: 'approved', flags: [] });

    // Far above the usual (20 and 30): flagged, so it waits even though it is small.
    bp = await ask(lyd(200));
    expect(bp.payouts[0]).toMatchObject({ status: 'requested', flags: ['unusual_amount'] });
    await ledgerBalances();
  });

  it('makes the weekly payout by itself on the shop\'s day, once, keeping what the shop asked to keep', async () => {
    const payouts = app.get(PayoutsService);
    const now = new Date();
    const { weekday, day } = tripoliWeek(now);
    // While weekly payouts are off for the shop, its setting is refused.
    await http().put('/api/seller/money/auto').set('Authorization', shop.auth).send({ on: true, day: weekday, keep: lyd(10) }).expect(403);
    await switches({ autoPayouts: { mode: 'chosen', chosen: [shop.id] } }, { claimsHoldHours: 0 });
    await http().put('/api/seller/money/auto').set('Authorization', shop.auth).send({ on: true, day: weekday, keep: lyd(10) }).expect(200);
    const before = (await money()).bankPayout;
    expect(before.auto).toEqual({ on: true, day: weekday, keep: lyd(10) });

    const at = new Date(Math.max(now.getTime(), day.getTime() + 9 * 3600_000));
    await kv.del('auto-payouts:lock');
    expect(await payouts.autoRun(at)).toBe(1);
    const after = (await money()).bankPayout;
    expect(after.payouts[0]).toMatchObject({ amount: before.available - lyd(10), fee: lyd(1) });
    // Only what it keeps is left, and a second run the same day makes nothing.
    expect((await money()).split.available).toBe(lyd(10));
    await kv.del('auto-payouts:lock');
    expect(await payouts.autoRun(at)).toBe(0);
    // Not before 08:00.
    await kv.del('auto-payouts:lock');
    expect(await payouts.autoRun(new Date(day.getTime() + 7 * 3600_000))).toBe(0);
    await ledgerBalances();
  });

  it('gives the shop a short-lived link to its statement (page and Excel) and a receipt, never another shop\'s', async () => {
    const bp = (await money()).bankPayout;
    const id = bp.payouts[0].id;
    const r = await http().post('/api/seller/money/doc-link').set('Authorization', shop.auth).send({ kind: 'receipt', id }).expect(200);
    const receipt = (await http().get(`/api/public/money/doc/${r.body.token}`).expect(200)).body;
    expect(receipt).toMatchObject({ kind: 'receipt', channel: 'bank', amount: bp.payouts[0].amount, reference: expect.stringMatching(/^WP[0-9A-F]{8}$/) });
    expect(JSON.stringify(receipt)).not.toMatch(/LY\d{20}/);
    // Another account's payout: not found.
    await http().post('/api/seller/money/doc-link').set('Authorization', shop.auth).send({ kind: 'receipt', id: '00000000-0000-4000-8000-000000000000' }).expect(404);

    const s = await http().post('/api/seller/money/doc-link').set('Authorization', shop.auth).send({ kind: 'statement' }).expect(200);
    const st = (await http().get(`/api/public/money/doc/${s.body.token}`).expect(200)).body;
    expect(st.kind).toBe('statement');
    expect(st.lines.length).toBeGreaterThan(0);
    expect(st.totalIn).toBeGreaterThan(0);
    const x = await http().get(`/api/public/money/doc/${s.body.token}/xlsx`).buffer(true).parse((res, cb) => {
      const parts: Buffer[] = [];
      res.on('data', (c: Buffer) => parts.push(c));
      res.on('end', () => cb(null, Buffer.concat(parts)));
    }).expect(200);
    expect(x.headers['content-type']).toContain('spreadsheetml');
    expect((x.body as Buffer).subarray(0, 2).toString()).toBe('PK');
    // A receipt link has no Excel file, a made-up token reads nothing, and a backwards range is refused.
    await http().get(`/api/public/money/doc/${r.body.token}/xlsx`).expect(404);
    await http().get('/api/public/money/doc/AAAAAAAAAAAAAAAAAAAAAAAA').expect(404);
    await http().post('/api/seller/money/doc-link').set('Authorization', shop.auth).send({ kind: 'statement', from: '2026-12-10', to: '2026-12-01' }).expect(400);
  });
});
