import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { lyd } from '@wasly/shared';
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

/**
 * One order from start to end, as the people do it, with the default rules (the stop-distance check on):
 * the seller orders from a chat, the recipient drops a pin, a driver takes it and delivers it, the recipient
 * follows and rates it, the driver hands the cash in, the seller is paid, and the books balance to zero.
 */
describeDb('the whole journey of one order (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());

  async function login(phone: string, appName: string) {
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

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });
    await pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL,
      REDIS_URL: 'redis://unused:6379',
      JWT_ACCESS_SECRET: 'a'.repeat(32),
      SUPER_ADMIN_PHONE: '0910000000',
      FILES_DIR: filesDir,
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config, kv)] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  it('goes from a chat message to a paid seller, and the books balance', async () => {
    const jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#808080' } }).jpeg().toBuffer();
    const admin = await login('0910000000', 'admin');
    const asAdmin = (method: 'get' | 'post' | 'put', path: string) => http()[method](`/api/admin/${path}`).set('Authorization', admin.auth);
    await asAdmin('post', 'zones/load-draft').expect(201);

    // The seller signs up and adds the shop.
    const seller = await login('0921111111', 'seller');
    const asSeller = (method: 'get' | 'post' | 'put' | 'patch', path: string) => http()[method](`/api/seller/${path}`).set('Authorization', seller.auth);
    await asSeller('patch', 'profile').send({ name: 'Huda', shopName: 'Huda Shop', sellerType: 'social' }).expect(200);
    const address = (await asSeller('post', 'addresses').send({ label: 'Shop', ...site('Dahra') }).expect(201)).body;

    // A driver, registered at the office, goes online near the shop.
    const driver = await login('0930000101', 'driver');
    await pool.query(`update users set status = 'active', name = 'Ali' where id = $1`, [driver.id]);
    await signCurrentContract(pool, driver.id);
    await pool.query(`update driver_profiles set vehicle_type = 'motorbike' where user_id = $1`, [driver.id]);
    const asDriver = (method: 'get' | 'post' | 'put', path: string) => http()[method](`/api/driver/${path}`).set('Authorization', driver.auth);
    const at = (p: { lat: number; lng: number }) => asDriver('post', 'location').send({ ...p, accuracy: 10 }).expect(204);
    const photo = async (kind: string) =>
      (await http().post('/api/photos').set('Authorization', driver.auth).field('kind', kind).attach('photo', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' }).expect(201)).body.id;
    await asDriver('put', 'online').send({ online: true }).expect(200);
    await at(north(site('Dahra'), 150));

    // The seller orders without knowing where the customer is: the customer will drop a pin.
    const goods = lyd(120);
    const order = (
      await asSeller('post', 'orders')
        .send({
          pickup: { addressId: address.id },
          drop: { askRecipient: true },
          parcel: { size: 'shoebox' },
          vehicle: 'motorbike',
          paymentMethod: 'cash',
          feePayer: 'recipient',
          goodsAmount: goods,
          recipient: { name: 'Sara', phone: '0925551234' },
        })
        .expect(201)
    ).body;
    expect(order.status).toBe('awaiting_location');

    // The recipient opens the link and drops the pin; the order is priced and the search starts.
    expect((await http().get(`/api/public/locate/${order.locationToken}`).expect(200)).body).toMatchObject({ recipientName: 'Sara', shopName: 'Huda Shop' });
    await http().post(`/api/public/locate/${order.locationToken}`).send(site('Ben Ashour')).expect(200);
    const priced = (await asSeller('get', `orders/${order.id}`).expect(200)).body;
    expect(priced.status).toBe('pending');
    const collects = priced.quote.driverCollects as number;
    expect(collects).toBe(goods + priced.quote.delivery);

    // The driver gets the offer and takes it.
    await app.get(DispatchService).tick();
    const offer = (await asDriver('get', 'work').expect(200)).body.offer;
    expect(offer.orderId).toBe(order.id);
    await asDriver('post', `offers/${offer.id}/accept`).expect(200);
    expect((await asSeller('get', `orders/${order.id}`)).body.driver).toMatchObject({ name: 'Ali' });

    // At the shop: arrive, photograph the parcel, go. The recipient gets the tracking link by SMS.
    await asDriver('post', 'job/arrived').expect(200);
    await asDriver('post', 'job/picked-up').send({ photoIds: [await photo('pickup')] }).expect(200);
    const sms = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e)).filter((e: { phone: string }) => e.phone === '+218925551234');
    const trackToken = (await asSeller('get', `orders/${order.id}`)).body.trackToken as string;
    expect(sms.some((s: { message: string }) => s.message.includes(`/t/${trackToken}`))).toBe(true);
    expect((await http().get(`/api/public/track/${trackToken}`).expect(200)).body.stage).toBeTruthy();

    // Too far from the door to say "arrived"; then at the door, collect the cash and deliver.
    await at(north(site('Ben Ashour'), 3000));
    expect((await asDriver('post', 'job/arrived').expect(409)).body.error).toBe('too_far_from_stop');
    await at(north(site('Ben Ashour'), 60));
    await asDriver('post', 'job/arrived').expect(200);
    const done = (await asDriver('post', 'job/delivered').send({ photoIds: [], cashConfirmed: true }).expect(200)).body;
    expect(done).toMatchObject({ status: 'delivered', cashCollected: collects });

    // The recipient rates it from the same link.
    await http().post(`/api/public/track/${trackToken}/rating`).send({ stars: 5, comment: 'Fast' }).expect(200);

    // The driver hands the cash in at the desk.
    const owed = (await asDriver('get', 'work')).body.money.owed as number;
    expect(owed).toBeGreaterThan(0);
    await asAdmin('post', `money/drivers/${driver.id}/settle`).send({ amount: owed }).expect(200);
    expect((await asDriver('get', 'work')).body.money.owed).toBe(0);

    // The seller is owed what the quote promised (the goods price less the cash-on-delivery fee) and is paid in cash.
    const m = (await asAdmin('get', `money/sellers/${seller.id}`).expect(200)).body;
    expect(m.cash).toBe(priced.quote.sellerReceives);
    await asAdmin('post', 'money/payouts').send({ sellerId: seller.id, channel: 'cash', amount: m.cash }).expect(200);
    const after = (await asAdmin('get', `money/sellers/${seller.id}`)).body;
    expect(after.cash).toBe(0);

    // Everything adds up, and the day's report shows it.
    expect((await app.get(FinanceService).checks()).ok).toBe(true);
    const order2 = (await asAdmin('get', `orders/${order.id}`)).body;
    expect(order2).toMatchObject({ status: 'delivered', rating: { stars: 5 } });
    const events = (order2.events as { type: string }[]).map((e) => e.type);
    expect(events).toEqual(expect.arrayContaining(['created', 'located', 'assigned', 'arrived_pickup', 'picked_up', 'arrived_drop', 'delivered']));
    const today = new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);
    const report = (await asAdmin('get', `reports?from=${today}&to=${today}`).expect(200)).body;
    expect(report.totals).toMatchObject({ orders: 1, delivered: 1 });
  });
});
