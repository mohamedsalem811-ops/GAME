import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { DEFAULT_FINANCE_SETTINGS, lyd, type Quote } from '@wasly/shared';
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
const north = (p: { lat: number; lng: number }, m: number) => ({ lat: p.lat + m / 111_000, lng: p.lng });

type Order = { id: string; code: string; quote: Quote; deliveryCode: string | null };

describeDb('money: a test day of cash and transfer orders balances (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  let dispatch: DispatchService;
  let finance: FinanceService;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  let admin: string;
  let seller: { auth: string; id: string };
  let driverA: { auth: string; id: string };
  let jpeg: Buffer;

  async function login(phone: string, appName: string) {
    const e164 = `+218${phone.slice(1)}`;
    await kv.del(`otp:cooldown:${e164}`);
    await http().post('/api/auth/otp/request').send({ phone, app: appName }).expect(200);
    const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
    const code = entries.reverse().find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
    const res = await http().post('/api/auth/otp/verify').send({ phone, app: appName, code }).expect(200);
    // Sellers accept the terms before ordering; every test seller has.
    if (appName === 'seller' && res.status === 200) await http().post('/api/me/terms').set('Authorization', `Bearer ${res.body.accessToken}`).send({ version: 1 }).expect(200);
    return { auth: `Bearer ${res.body.accessToken}`, id: res.body.user.id as string };
  }

  const work = async () => (await http().get('/api/driver/work').set('Authorization', driverA.auth).expect(200)).body;
  const step = (path: string, body: object = {}) => http().post(`/api/driver/job/${path}`).set('Authorization', driverA.auth).send(body);
  const asAdmin = (method: 'get' | 'post' | 'put', path: string) => http()[method](`/api/admin/${path}`).set('Authorization', admin);
  async function photo(kind: string) {
    const res = await http()
      .post('/api/photos')
      .set('Authorization', driverA.auth)
      .field('kind', kind)
      .attach('photo', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' })
      .expect(201);
    return res.body.id as string;
  }

  async function newOrder(paymentMethod: 'cash' | 'transfer' | 'prepaid', feePayer: 'recipient' | 'seller', goods = lyd(100)): Promise<Order> {
    const [address] = (await http().get('/api/seller/addresses').set('Authorization', seller.auth)).body;
    const res = await http()
      .post('/api/seller/orders')
      .set('Authorization', seller.auth)
      .send({
        pickup: { addressId: address.id },
        drop: { point: site('Ben Ashour') },
        parcel: { size: 'shoebox' },
        vehicle: 'motorbike',
        paymentMethod,
        feePayer,
        goodsAmount: paymentMethod === 'prepaid' ? 0 : goods,
        recipient: { name: 'Sara', phone: '0925551234' },
      });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body;
  }

  async function assigned(...args: Parameters<typeof newOrder>) {
    const order = await newOrder(...args);
    await dispatch.tick();
    const offer = (await work()).offer;
    expect(offer?.orderId).toBe(order.id);
    await http().post(`/api/driver/offers/${offer.id}/accept`).set('Authorization', driverA.auth).expect(200);
    return order;
  }

  /** Picks up and arrives, then tries to hand over; returns the response body after checking its status. */
  async function deliver(order: Order, status = 200) {
    await step('picked-up', { photoIds: [await photo('pickup')] }).expect(200);
    await step('arrived').expect(200);
    const res = await step('delivered', { cashConfirmed: true, ...(order.deliveryCode ? { code: order.deliveryCode } : {}) });
    expect(res.status, JSON.stringify(res.body)).toBe(status);
    return res.body;
  }

  const owed = async () => (await http().get('/api/driver/money').set('Authorization', driverA.auth).expect(200)).body.owed as number;
  const sellerMoney = async () => (await http().get('/api/seller/money').set('Authorization', seller.auth).expect(200)).body;
  const books = () => finance.checks();

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });
    await pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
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
    // These tests move drivers without reporting where they are; the stop-distance check has its own test.
    await pool.query(`insert into app_settings (key, value) values ('dispatch', '{"stopMaxMeters":0}')`);
    dispatch = app.get(DispatchService);
    finance = app.get(FinanceService);
    jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#808080' } }).jpeg().toBuffer();
    admin = (await login('0910000000', 'admin')).auth;
    await http().post('/api/admin/zones/load-draft').set('Authorization', admin).expect(201);
    seller = await login('0921111111', 'seller');
    await http().post('/api/seller/addresses').set('Authorization', seller.auth).send({ label: 'Shop', ...site('Dahra') }).expect(201);
    driverA = await login('0930000101', 'driver');
    await pool.query(`update users set status = 'active', name = 'A' where id = $1`, [driverA.id]);
    await signCurrentContract(pool, driverA.id);
    await pool.query(`update driver_profiles set vehicle_type = 'motorbike' where user_id = $1`, [driverA.id]);
    await http().put('/api/driver/online').set('Authorization', driverA.auth).send({ online: true }).expect(200);
    await http().post('/api/driver/location').set('Authorization', driverA.auth).send({ ...north(site('Dahra'), 300), accuracy: 8 }).expect(204);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  it('lets only the super admin change the money settings', async () => {
    const s = (await asAdmin('get', 'settings/finance').expect(200)).body;
    expect(s).toEqual(DEFAULT_FINANCE_SETTINGS);
    const next = { ...s, bank: { bankName: 'Bank of Tripoli', accountName: 'Wasly', accountNumber: '001-22-333', iban: '' }, cashPoint: { address: 'Dahra office', hours: '9–17' } };
    expect((await asAdmin('put', 'settings/finance').send(next).expect(200)).body.bank.bankName).toBe('Bank of Tripoli');
    await http().put('/api/admin/settings/finance').set('Authorization', seller.auth).send(next).expect(403);
    await asAdmin('put', 'settings/finance').send({ ...next, withdrawDailyLimit: -1 }).expect(400);
  });

  it('splits a cash delivery between the driver, the seller and Wasly', async () => {
    const order = await assigned('cash', 'recipient');
    const q = order.quote;
    await step('arrived').expect(200);
    expect((await deliver(order)).status).toBe('delivered');
    expect(await owed()).toBe(q.driverCollects - q.driverShare);
    expect((await sellerMoney()).cash).toBe(q.sellerReceives);
    const lines = (await asAdmin('get', `orders/${order.id}/money`).expect(200)).body.lines;
    expect(lines.reduce((s: number, l: { amount: number }) => s + l.amount, 0)).toBe(0);
    expect((await books()).ok).toBe(true);
  });

  it('collects the delivery price on a prepaid order when the recipient pays it', async () => {
    const before = await owed();
    const order = await assigned('prepaid', 'recipient');
    expect(order.quote.driverCollects).toBe(order.quote.delivery);
    await deliver(order);
    expect(await owed()).toBe(before + order.quote.driverCollects - order.quote.driverShare);
    expect((await books()).ok).toBe(true);
  });

  it('holds a transfer order at the door until finance confirms the money', async () => {
    const before = await owed();
    const sellerBefore = await sellerMoney();
    const order = await assigned('transfer', 'recipient');
    const job = (await work()).job;
    expect(job.transfer).toEqual({ amount: order.quote.recipientPays, confirmed: false, mustConfirm: true });
    expect((await deliver(order, 409)).error).toBe('transfer_not_confirmed');

    const pending = (await asAdmin('get', 'money').expect(200)).body.transfers;
    expect(pending.map((t: { id: string; action: string }) => [t.id, t.action])).toContainEqual([order.id, 'confirm']);
    await asAdmin('post', `orders/${order.id}/transfer/confirm`).send({ ref: 'BANK-7781' }).expect(200);
    await asAdmin('post', `orders/${order.id}/transfer/confirm`).send({ ref: 'BANK-7781' }).expect(409);
    expect((await work()).job.transfer.confirmed).toBe(true);
    await step('delivered', { cashConfirmed: true }).expect(200);

    // Nothing in the driver's hands but their share, owed to them.
    expect(await owed()).toBe(before - order.quote.driverShare);
    const after = await sellerMoney();
    expect(after.bank - sellerBefore.bank).toBe(order.quote.sellerReceives);
    expect(after.lines[0]).toMatchObject({ kind: 'delivery', channel: 'bank', orderCode: order.code });
    expect((await books()).ok).toBe(true);
  });

  it('charges the seller the cancellation fee, shared with the driver who was on the way', async () => {
    const before = await owed();
    const sellerBefore = await sellerMoney();
    const order = await assigned('cash', 'recipient');
    const res = await http().post(`/api/seller/orders/${order.id}/cancel`).set('Authorization', seller.auth).send({}).expect(200);
    const fee = res.body.cancellationFee as number;
    expect(fee).toBeGreaterThan(0);
    const share = Math.round((fee * 80) / 100);
    expect(await owed()).toBe(before - share);
    expect((await sellerMoney()).cash).toBe(sellerBefore.cash - fee);
    expect((await books()).ok).toBe(true);
  });

  it('charges the return fee and waiting time when a delivery fails', async () => {
    const sellerBefore = await sellerMoney();
    const order = await assigned('cash', 'recipient');
    await step('picked-up', { photoIds: [await photo('pickup')] }).expect(200);
    await step('arrived').expect(200);
    for (let i = 0; i < 3; i++) await step('call', { to: 'recipient' }).expect(204);
    // The driver waited 25 minutes: 10 free, then two blocks of 10.
    await pool.query(`update orders set arrived_drop_at = now() - interval '25 minutes' where id = $1`, [order.id]);
    await pool.query(`update order_events set at = now() - interval '5 minutes' where order_id = $1 and type = 'call'`, [order.id]);
    await step('failed', { reason: 'no_answer', photoIds: [await photo('attempt')] }).expect(200);
    await step('returned', { photoIds: [await photo('return')] }).expect(200);

    const lines = (await asAdmin('get', `orders/${order.id}/money`).expect(200)).body.lines as { kind: string; account: string; amount: number }[];
    const fee = (kind: string) => lines.find((l) => l.kind === kind && l.account === 'seller_cash')?.amount;
    expect(fee('return_fee')).toBe(Math.round(order.quote.delivery / 2));
    expect(fee('waiting_fee')).toBe(lyd(4));
    expect((await sellerMoney()).cash).toBe(sellerBefore.cash - fee('return_fee')! - fee('waiting_fee')!);
    expect((await books()).ok).toBe(true);
  });

  it('takes cash at the desk, never more than the driver holds, with an SMS receipt', async () => {
    const held = await owed();
    expect(held).toBeGreaterThan(0);
    const found = (await asAdmin('get', `money/drivers/find?q=${encodeURIComponent((await http().get('/api/driver/money').set('Authorization', driverA.auth)).body.qr)}`).expect(200)).body;
    expect(found.id).toBe(driverA.id);
    expect((await asAdmin('get', 'money/drivers/find?q=0930000101').expect(200)).body.id).toBe(driverA.id);

    // Too much is refused; the same form, corrected, goes through; sending it again does not.
    const formId = crypto.randomUUID();
    expect((await asAdmin('post', `money/drivers/${driverA.id}/settle`).send({ amount: held + 1, requestId: formId }).expect(422)).body.error).toBe('amount_too_high');
    const part = Math.floor(held / 2);
    const res = (await asAdmin('post', `money/drivers/${driverA.id}/settle`).send({ amount: part, requestId: formId }).expect(200)).body;
    expect((await asAdmin('post', `money/drivers/${driverA.id}/settle`).send({ amount: part, requestId: formId }).expect(409)).body.error).toBe('already_done');
    expect(res).toMatchObject({ owed: held - part });
    expect(res.receipt).toMatch(/^[0-9A-F]{8}$/);
    const sms = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e)).find((e: { phone: string }) => e.phone === '+218930000101');
    expect(sms.message).toContain(res.receipt);
    await asAdmin('post', `money/drivers/${driverA.id}/settle`).send({ amount: held - part }).expect(200);
    expect(await owed()).toBe(0);
    // Paying the driver what Wasly owes is a negative settlement; nothing owed, nothing to pay.
    await asAdmin('post', `money/drivers/${driverA.id}/settle`).send({ amount: -1 }).expect(422);
    expect((await asAdmin('get', 'money').expect(200)).body.accounts.cashDesk).toBe(held);
    expect((await books()).ok).toBe(true);
  });

  it('stops offers when the driver holds too much cash, or for too long', async () => {
    const order = await assigned('cash', 'recipient', lyd(200));
    await step('arrived').expect(200);
    await deliver(order);
    const held = await owed();
    const s = (await asAdmin('get', 'settings/finance')).body;

    await asAdmin('put', 'settings/finance').send({ ...s, driverCashLimit: held - 1 }).expect(200);
    expect((await work()).money).toMatchObject({ owed: held, blocked: 'limit' });
    const waiting = await newOrder('cash', 'recipient');
    await dispatch.tick();
    expect((await work()).offer).toBeNull();

    await asAdmin('put', 'settings/finance').send(s).expect(200);
    await pool.query(`update driver_profiles set cash_owed_since = now() - interval '49 hours' where user_id = $1`, [driverA.id]);
    expect((await work()).money.blocked).toBe('late');
    await dispatch.tick();
    expect((await work()).offer).toBeNull();

    // Settled: offers come back.
    await asAdmin('post', `money/drivers/${driverA.id}/settle`).send({ amount: held }).expect(200);
    expect((await work()).money.blocked).toBeNull();
    await pool.query(`update orders set status = 'cancelled' where id = $1`, [waiting.id]);
  });

  it('lets the seller withdraw their balance and collect it in cash at the office, within the daily limit', async () => {
    const asSeller = (path: string, body: object = {}) => http().post(`/api/seller/${path}`).set('Authorization', seller.auth).send(body);
    const sms = async () => (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e)).filter((e: { phone: string }) => e.phone === '+218921111111');
    const finance = async (patch: object) => {
      const cur = (await asAdmin('get', 'settings/finance').expect(200)).body;
      await asAdmin('put', 'settings/finance').send({ ...cur, ...patch }).expect(200);
    };
    let m = await sellerMoney();
    expect(m.cash).toBeGreaterThan(0);
    expect(m.bank).toBeGreaterThan(0);
    expect(m).toMatchObject({ available: m.cash + m.bank, withdrawable: m.cash + m.bank, withdrawal: null, dailyLimit: lyd(5000) });
    const start = m.available;

    // A daily limit of 30: the request is for 30, and only one may be open.
    await finance({ withdrawDailyLimit: lyd(30) });
    m = (await asSeller('money/withdraw').expect(200)).body;
    expect(m.withdrawal).toMatchObject({ amount: lyd(30), status: 'requested' });
    expect((await asSeller('money/withdraw').expect(409)).body.error).toBe('withdrawal_open');
    // The seller cancels; a cancelled request doesn't count towards the limit.
    expect((await asSeller('money/withdraw/cancel').expect(200)).body.withdrawal).toBeNull();
    const w = (await asSeller('money/withdraw').expect(200)).body.withdrawal;
    expect(w.amount).toBe(lyd(30));

    // The office prepares it: the seller gets an SMS with the office address.
    const open = (await asAdmin('get', 'money').expect(200)).body.withdrawals;
    expect(open.find((x: { id: string }) => x.id === w.id)).toMatchObject({ sellerId: seller.id, status: 'requested' });
    await asAdmin('post', `money/withdrawals/${w.id}/ready`).send({}).expect(200);
    await asAdmin('post', `money/withdrawals/${w.id}/ready`).send({}).expect(409);
    expect((await sms())[0].message).toContain('Dahra office');
    expect((await sellerMoney()).withdrawal.status).toBe('ready');

    // Handed over, once, with a receipt.
    const requestId = crypto.randomUUID();
    const paid = (await asAdmin('post', `money/withdrawals/${w.id}/pay`).send({ requestId }).expect(200)).body;
    expect(paid.paid).toBe(lyd(30));
    await asAdmin('post', `money/withdrawals/${w.id}/pay`).send({ requestId: crypto.randomUUID() }).expect(409);
    expect((await sms())[0].message).toContain(paid.receipt);
    m = await sellerMoney();
    expect(m).toMatchObject({ available: start - lyd(30), withdrawal: null, withdrawable: 0 });

    // The limit is used up for today; staff can lift it.
    expect((await asSeller('money/withdraw').expect(422)).body.error).toBe('daily_limit_reached');
    await finance({ withdrawDailyLimit: 0 });

    // The office can cancel, with a reason the seller reads.
    const w2 = (await asSeller('money/withdraw').expect(200)).body.withdrawal;
    expect(w2.amount).toBe(start - lyd(30));
    await http().post(`/api/admin/money/withdrawals/${w2.id}/cancel`).set('Authorization', seller.auth).send({ note: 'no' }).expect(403);
    await asAdmin('post', `money/withdrawals/${w2.id}/cancel`).send({ note: 'Please come with your ID' }).expect(200);
    expect((await sms())[0].message).toContain('Please come with your ID');

    // The rest, in one go: both sides reach zero and the books balance.
    const w3 = (await asSeller('money/withdraw').expect(200)).body.withdrawal;
    await asAdmin('post', `money/withdrawals/${w3.id}/pay`).send({}).expect(200);
    m = await sellerMoney();
    expect(m).toMatchObject({ cash: 0, bank: 0, available: 0 });
    expect((await asSeller('money/withdraw').expect(422)).body.error).toBe('nothing_to_withdraw');
    expect((await books()).ok).toBe(true);
    await finance({ withdrawDailyLimit: lyd(5000) });
  });

  it('keeps the smallest withdrawal, and pays no more than is owed when a fee comes in after the request', async () => {
    const order = await assigned('cash', 'recipient');
    await deliver(order);
    const before = await sellerMoney();
    const cur = (await asAdmin('get', 'settings/finance').expect(200)).body;
    await asAdmin('put', 'settings/finance').send({ ...cur, payoutMinimum: before.available + 1 }).expect(200);
    expect((await http().post('/api/seller/money/withdraw').set('Authorization', seller.auth).send({}).expect(422)).body.error).toBe('below_payout_minimum');
    await asAdmin('put', 'settings/finance').send({ ...cur, payoutMinimum: 0 }).expect(200);
    const w = (await http().post('/api/seller/money/withdraw').set('Authorization', seller.auth).send({}).expect(200)).body.withdrawal;
    // A correction against the seller lands before they collect.
    await asAdmin('post', 'money/adjust').send({ account: 'seller_cash', partyId: seller.id, amount: -lyd(5), note: 'test fee' }).expect(200);
    const paid = (await asAdmin('post', `money/withdrawals/${w.id}/pay`).send({}).expect(200)).body;
    expect(paid.paid).toBe(w.amount - lyd(5));
    expect((await sellerMoney()).available).toBe(0);
    await asAdmin('put', 'settings/finance').send(cur).expect(200);
    expect((await books()).ok).toBe(true);
  });

  it('nets a seller who owes fees on one side', async () => {
    // A seller-paid delivery on a prepaid order: the seller owes the delivery price on the cash side.
    const order = await assigned('prepaid', 'seller');
    await deliver(order);
    let m = await sellerMoney();
    expect(m.cash).toBe(-order.quote.delivery);
    // A transfer order puts more than that on the bank side.
    const t = await assigned('transfer', 'recipient');
    await asAdmin('post', `orders/${t.id}/transfer/confirm`).send({ ref: 'BANK-2' }).expect(200);
    await deliver(t);
    m = await sellerMoney();
    expect(FinanceService.payable(m)).toEqual({ bank: m.bank + m.cash, cash: 0 });
    await asAdmin('post', 'money/payouts').send({ sellerId: seller.id, channel: 'bank', amount: m.bank }).expect(422);
    m = (await asAdmin('post', 'money/payouts').send({ sellerId: seller.id, channel: 'bank', amount: m.bank + m.cash }).expect(200)).body;
    expect(m).toMatchObject({ cash: 0, bank: 0 });
  });

  it('refunds a confirmed transfer when the order is cancelled, and only the super admin adjusts', async () => {
    const order = await newOrder('transfer', 'recipient');
    await asAdmin('post', `orders/${order.id}/transfer/confirm`).send({ ref: 'BANK-3' }).expect(200);
    await asAdmin('post', `orders/${order.id}/transfer/refund`).send({ ref: 'R-1' }).expect(409);
    await http().post(`/api/seller/orders/${order.id}/cancel`).set('Authorization', seller.auth).send({}).expect(200);
    expect((await asAdmin('get', 'money')).body.transfers.find((x: { id: string }) => x.id === order.id).action).toBe('refund');
    await asAdmin('post', `orders/${order.id}/transfer/refund`).send({ ref: 'R-1' }).expect(200);
    expect((await asAdmin('get', 'money')).body.transfers.find((x: { id: string }) => x.id === order.id)).toBeUndefined();

    await asAdmin('post', 'money/adjust').send({ account: 'seller_cash', partyId: seller.id, amount: lyd(5), note: 'Goodwill' }).expect(200);
    // In the seller's favour: Wasly owes them 5 LYD more.
    expect((await sellerMoney()).cash).toBe(lyd(5));
    expect((await books()).ok).toBe(true);
    // A driver total that drifts from the entries shows up in the checks.
    await pool.query(`update driver_profiles set cash_owed = cash_owed + 1 where user_id = $1`, [driverA.id]);
    expect((await books()).driverMismatch).toEqual([driverA.id]);
    await pool.query(`update driver_profiles set cash_owed = cash_owed - 1 where user_id = $1`, [driverA.id]);

    const end = (await asAdmin('get', 'money').expect(200)).body;
    expect(end.checks).toMatchObject({ ok: true, total: 0 });
    const a = end.accounts;
    // Everything Wasly holds is owed to someone or is its own.
    expect(a.cashDesk + a.bank + a.driversHold).toBe(a.owedToSellers + a.transfersHeld + a.revenue);
  });
});
