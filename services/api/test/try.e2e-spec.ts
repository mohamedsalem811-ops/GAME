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
import { signCurrentContract } from './contract-helper';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const site = (nameEn: string) => {
  const s = TRIPOLI_SITES.find((x) => x.nameEn === nameEn)!;
  return { lat: s.lat, lng: s.lng };
};

describeDb('try at the door: fee, timer and the three outcomes (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  let dispatch: DispatchService;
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
  const order = (extra: Record<string, unknown> = {}) =>
    http()
      .post('/api/seller/orders')
      .set('Authorization', shop.auth)
      .send({
        pickup: { addressId },
        drop: { point: site('Ben Ashour') },
        parcel: { size: 'shoebox', pieces: 3 },
        vehicle: 'motorbike',
        paymentMethod: 'cash',
        feePayer: 'recipient',
        goodsAmount: lyd(300),
        recipient: { name: 'Sara', phone: '0925551234' },
        handling: ['try_on'],
        tryMinutes: 10,
        ...extra,
      });

  /** A try-on order, taken to the customer's door. */
  async function atTheDoor() {
    const res = await order();
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    await dispatch.tick();
    const offer = (await http().get('/api/driver/work').set('Authorization', driver.auth).expect(200)).body.offer;
    expect(offer.orderId).toBe(res.body.id);
    await http().post(`/api/driver/offers/${offer.id}/accept`).set('Authorization', driver.auth).expect(200);
    await step('arrived').expect(200);
    await step('picked-up', { photoIds: [await photo('pickup')] }).expect(200);
    await step('arrived').expect(200);
    return res.body as { id: string; deliveryCode: string | null; quote: { delivery: number; driverShare: number; sellerFees: number } };
  }

  /** Every ledger transaction adds up to zero. */
  async function ledgerBalances() {
    const { rows } = await pool.query(`select tx_id, sum(amount)::int as s from ledger_entries group by tx_id having sum(amount) <> 0`);
    expect(rows).toEqual([]);
  }
  const posted = async (orderId: string) =>
    (await pool.query(`select kind, account, amount from ledger_entries where order_id = $1 order by kind, account`, [orderId])).rows as { kind: string; account: string; amount: number }[];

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
    jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#808080' } }).jpeg().toBuffer();
    admin = await login('0910000000', 'admin');
    await http().post('/api/admin/zones/load-draft').set('Authorization', admin.auth).expect(201);
    shop = await login('0921400001', 'seller');
    addressId = (await http().post('/api/seller/addresses').set('Authorization', shop.auth).send({ label: 'Shop', ...site('Dahra') }).expect(201)).body.id;
    driver = await login('0911400001', 'driver');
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

  it('is refused while the switch is off, and only for cash orders with a wait chosen', async () => {
    await http()
      .put('/api/admin/settings/features')
      .set('Authorization', admin.auth)
      .send({ ...DEFAULT_FEATURE_SETTINGS, switches: { ...DEFAULT_FEATURE_SETTINGS.switches, handling: { mode: 'everyone', chosen: [] } } })
      .expect(200);
    expect((await order().expect(403)).body.error).toBe('feature_off');
    await http()
      .put('/api/admin/settings/features')
      .set('Authorization', admin.auth)
      .send({
        ...DEFAULT_FEATURE_SETTINGS,
        switches: { ...DEFAULT_FEATURE_SETTINGS.switches, handling: { mode: 'everyone', chosen: [] }, tryAtDoor: { mode: 'chosen', chosen: [shop.id] } },
      })
      .expect(200);
    await order({ tryMinutes: undefined }).expect(422);
    await order({ paymentMethod: 'prepaid' }).expect(422);
  });

  it('kept everything: a normal delivery, plus the try fee shared like waiting', async () => {
    const o = await atTheDoor();
    // The wait starts at the door, once.
    await step('try-outcome', { outcome: 'kept_all' }).expect(409);
    const started = (await step('try-start').expect(200)).body;
    expect(started.tryAtDoor).toMatchObject({ minutes: 10, outcome: null });
    expect(started.tryAtDoor.startedAt).toBeTruthy();
    await step('try-start').expect(409);
    const track = (await http().get(`/api/seller/orders/${o.id}`).set('Authorization', shop.auth).expect(200)).body;
    expect(track.tryAtDoor).toMatchObject({ minutes: 10, fee: DEFAULT_FEATURE_SETTINGS.numbers.tryFee10 });

    await step('try-outcome', { outcome: 'kept_all' }).expect(200);
    await step('delivered', { photoIds: [await photo('delivery')], cashConfirmed: true, code: o.deliveryCode ?? undefined }).expect(200);
    const lines = await posted(o.id);
    const fee = DEFAULT_FEATURE_SETTINGS.numbers.tryFee10;
    expect(lines.filter((l) => l.kind === 'try_fee').reduce((s, l) => s + (l.account === 'seller_cash' ? l.amount : 0), 0)).toBe(fee);
    // Ten minutes of trying on are not charged as waiting as well.
    expect(lines.some((l) => l.kind === 'waiting_fee')).toBe(false);
    await ledgerBalances();
  });

  it('kept some: paid as delivered with the cash taken, the rest comes back, the shop can dispute', async () => {
    const o = await atTheDoor();
    await step('try-start').expect(200);
    // An amount and a photo of what comes back are needed; the amount must cover the delivery.
    await step('try-outcome', { outcome: 'kept_some', collected: lyd(100) }).expect(400);
    expect((await step('try-outcome', { outcome: 'kept_some', collected: o.quote.delivery - 1, photoIds: [await photo('return')] }).expect(422)).body.error).toBe('invalid_input');
    const collected = lyd(100) + o.quote.delivery;
    const job = (await step('try-outcome', { outcome: 'kept_some', collected, piecesBack: 2, photoIds: [await photo('return')] }).expect(200)).body;
    expect(job.status).toBe('failed');
    const lines = await posted(o.id);
    // The driver holds the cash taken, less their share; the shop gets the goods kept, less the fee.
    const driverNet = lines.filter((l) => l.account === 'driver').reduce((s, l) => s + l.amount, 0);
    const fee = DEFAULT_FEATURE_SETTINGS.numbers.tryFee10;
    expect(driverNet).toBe(collected - o.quote.driverShare - Math.round(fee * 0.8));
    const shopNet = lines.filter((l) => l.account === 'seller_cash').reduce((s, l) => s + l.amount, 0);
    // The cash-collection fee still applies to what was paid.
    expect(shopNet).toBe(-(lyd(100) - o.quote.sellerFees - fee));
    await ledgerBalances();

    // The pieces come back with today's return step: no return fee, and the order counts as delivered.
    const back = (await step('returned', { photoIds: [await photo('return')] }).expect(200)).body;
    expect(back.status).toBe('delivered');
    expect((await posted(o.id)).some((l) => l.kind === 'return_fee')).toBe(false);

    const answer = (await http().post(`/api/support/kept-some/${o.id}`).set('Authorization', shop.auth).send({ accept: false, note: 'أخذت 3 قطع وليس قطعة واحدة' }).expect(200)).body;
    expect(answer.ticket).toBeTruthy();
    await http().post(`/api/support/kept-some/${o.id}`).set('Authorization', shop.auth).send({ accept: true }).expect(409);
    await ledgerBalances();
  });

  it('kept nothing: the failed-and-returned flow, with the try fee still charged', async () => {
    const o = await atTheDoor();
    await step('try-start').expect(200);
    const job = (await step('try-outcome', { outcome: 'kept_none' }).expect(200)).body;
    expect(job.status).toBe('failed');
    await step('returned', { photoIds: [await photo('return')] }).expect(200);
    const kinds = new Set((await posted(o.id)).map((l) => l.kind));
    expect(kinds.has('return_fee')).toBe(true);
    expect(kinds.has('try_fee')).toBe(true);
    expect(kinds.has('delivery')).toBe(false);
    await ledgerBalances();
  });
});
