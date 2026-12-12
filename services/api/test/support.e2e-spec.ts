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
import { DispatchService } from '../src/dispatch/dispatch.service';
import sharp from 'sharp';
import { signCurrentContract } from './contract-helper';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const site = (nameEn: string) => {
  const s = TRIPOLI_SITES.find((x) => x.nameEn === nameEn)!;
  return { lat: s.lat, lng: s.lng };
};

describeDb('support requests, the support desk and claims (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  let dispatch: DispatchService;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  let admin: string;
  let support: string;
  let finance: string;
  let seller: { auth: string; id: string; refresh: string };
  let driver: { auth: string; id: string; refresh: string };

  async function login(phone: string, appName: string, expect = 200) {
    const e164 = `+218${phone.slice(1)}`;
    await kv.del(`otp:cooldown:${e164}`);
    await http().post('/api/auth/otp/request').send({ phone, app: appName }).expect(200);
    const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
    const code = entries.find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
    const res = await http().post('/api/auth/otp/verify').send({ phone, app: appName, code }).expect(expect);
    // Sellers accept the terms before ordering; every test seller has.
    if (appName === 'seller' && res.status === 200) await http().post('/api/me/terms').set('Authorization', `Bearer ${res.body.accessToken}`).send({ version: 1 }).expect(200);
    return { auth: `Bearer ${res.body.accessToken}`, id: res.body.user?.id as string, refresh: res.body.refreshToken as string, body: res.body };
  }

  async function newOrder(auth = seller.auth, expect = 201) {
    const [address] = (await http().get('/api/seller/addresses').set('Authorization', auth)).body;
    const res = await http()
      .post('/api/seller/orders')
      .set('Authorization', auth)
      .send({
        pickup: { addressId: address.id },
        drop: { point: site('Ben Ashour') },
        parcel: { size: 'shoebox' },
        vehicle: 'motorbike',
        paymentMethod: 'cash',
        feePayer: 'recipient',
        goodsAmount: lyd(100),
        recipient: { name: 'Mona', phone: '0925551234' },
      })
      .expect(expect);
    return res.body;
  }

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
    dispatch = app.get(DispatchService);
    admin = (await login('0910000000', 'admin')).auth;
    await http().post('/api/admin/zones/load-draft').set('Authorization', admin).expect(201);
    await http().post('/api/admin/staff').set('Authorization', admin).send({ phone: '0910000001', role: 'support', name: 'Sup' }).expect(201);
    await http().post('/api/admin/staff').set('Authorization', admin).send({ phone: '0910000002', role: 'finance', name: 'Fin' }).expect(201);
    support = (await login('0910000001', 'admin')).auth;
    finance = (await login('0910000002', 'admin')).auth;
    seller = await login('0921111111', 'seller');
    await http().put('/api/seller/profile').set('Authorization', seller.auth).send({ name: 'Huda', shopName: 'Huda Boutique', sellerType: 'shop' });
    await pool.query(`update users set name = 'Huda' where id = $1`, [seller.id]);
    await pool.query(`insert into seller_profiles (user_id, shop_name) values ($1, 'Huda Boutique') on conflict (user_id) do update set shop_name = 'Huda Boutique'`, [seller.id]);
    await http().post('/api/seller/addresses').set('Authorization', seller.auth).send({ label: 'Shop', ...site('Dahra') }).expect(201);
    driver = await login('0930000001', 'driver');
    await pool.query(`update users set status = 'active', name = 'Salem' where id = $1`, [driver.id]);
    await signCurrentContract(pool, driver.id);
    await pool.query(`update driver_profiles set vehicle_type = 'motorbike' where user_id = $1`, [driver.id]);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  const balance = async (account: string, partyId: string) =>
    Number((await pool.query(`select coalesce(sum(amount), 0)::int as n from ledger_entries where account = $1 and party_id = $2`, [account, partyId])).rows[0].n);

  /** A new order, delivered by the test driver. */
  async function deliveredOrder() {
    await http().put('/api/driver/online').set('Authorization', driver.auth).send({ online: true }).expect(200);
    await http().post('/api/driver/location').set('Authorization', driver.auth).send({ ...site('Dahra'), accuracy: 8 }).expect(204);
    const order = await newOrder();
    await dispatch.tick();
    const offer = (await http().get('/api/driver/work').set('Authorization', driver.auth)).body.offer;
    await http().post(`/api/driver/offers/${offer.id}/accept`).set('Authorization', driver.auth).expect(200);
    await pool.query(`update orders set status = 'delivered', picked_up_at = now(), delivered_at = now() where id = $1`, [order.id]);
    return order;
  }

  let order: { id: string; code: string };
  let ticketId: string;

  it('lets a seller open a request with a photo, and hides it from others', async () => {
    order = await deliveredOrder();
    const jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#808080' } }).jpeg().toBuffer();
    const up = await http().post('/api/photos').set('Authorization', seller.auth).field('kind', 'chat').attach('photo', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' }).expect(201);

    const t = (
      await http()
        .post('/api/support/tickets')
        .set('Authorization', seller.auth)
        .send({ orderId: order.id, category: 'order', text: 'The parcel arrived broken', photoId: up.body.id, claim: { reason: 'damaged', amount: lyd(40) } })
        .expect(201)
    ).body;
    ticketId = t.id;
    expect(t).toMatchObject({ code: 'S-1', status: 'open', order: { id: order.id, code: order.code }, claim: { reason: 'damaged', amount: lyd(40), status: 'pending' } });

    const chat = (await http().get(`/api/support/tickets/${t.id}/messages`).set('Authorization', seller.auth).expect(200)).body;
    expect(chat).toMatchObject({ thread: 'support', title: 'S-1', open: true, other: { role: 'staff' } });
    expect(chat.messages.map((m: { kind: string }) => m.kind)).toEqual(['text', 'photo']);

    // Not someone else's order, nor a claim from a driver.
    await http().get(`/api/support/tickets/${t.id}/messages`).set('Authorization', driver.auth).expect(404);
    expect((await http().post('/api/support/tickets').set('Authorization', driver.auth).send({ orderId: order.id, category: 'order', text: 'Customer paid less', claim: { reason: 'other', amount: 1000 } }).expect(403)).body.error).toBe('claim_not_allowed');
    const d = (await http().post('/api/support/tickets').set('Authorization', driver.auth).send({ orderId: order.id, category: 'money', text: 'Customer paid less' }).expect(201)).body;
    expect(d.code).toBe('S-2');
    await http().post('/api/support/tickets').set('Authorization', driver.auth).send({ category: 'app', text: 'x' }).expect(400);
    await http().post('/api/support/tickets').set('Authorization', seller.auth).send({ category: 'other', text: 'A claim', claim: { reason: 'lost', amount: 1000 } }).expect(400);
  });

  it('runs the desk: replies, internal notes, status and counts', async () => {
    await http().get('/api/admin/support').set('Authorization', seller.auth).expect(403);
    let desk = (await http().get('/api/admin/support').set('Authorization', support).expect(200)).body;
    expect(desk.counts).toEqual({ open: 2, waiting: 0, needsReply: 2, claimsPending: 1 });
    expect(desk.tickets[0]).toMatchObject({ opener: { role: 'seller', name: 'Huda Boutique', phone: '+218921111111' }, awaitingStaff: true, assignee: null });

    await http().post(`/api/admin/support/${ticketId}/messages`).set('Authorization', support).send({ kind: 'text', text: 'Driver says it was fine at pickup', internal: true }).expect(200);
    await http().post(`/api/admin/support/${ticketId}/messages`).set('Authorization', support).send({ kind: 'text', text: 'Sorry! We are checking.' }).expect(200);
    const detail = (await http().get(`/api/admin/support/${ticketId}`).set('Authorization', support).expect(200)).body;
    expect(detail.ticket).toMatchObject({ status: 'waiting', assignee: { name: 'Sup' }, awaitingStaff: false, orderInfo: { code: order.code, driver: { name: 'Salem' } } });
    expect(detail.chat.messages.map((m: { internal: boolean }) => m.internal)).toEqual([false, false, true, false]);

    // The seller sees the reply, not the note, as unread.
    const mine = (await http().get('/api/support/tickets').set('Authorization', seller.auth).expect(200)).body;
    expect(mine).toMatchObject({ unread: 1, tickets: [{ id: ticketId, unread: 1 }] });
    const chat = (await http().get(`/api/support/tickets/${ticketId}/messages`).set('Authorization', seller.auth).expect(200)).body;
    expect(chat.messages.map((m: { text: string | null }) => m.text)).toEqual(['The parcel arrived broken', null, 'Sorry! We are checking.']);
    expect(chat.messages[2].fromName).toBe('وصّلي');
    expect((await http().get('/api/support/tickets').set('Authorization', seller.auth)).body.unread).toBe(0);

    // Closed, then reopened by the seller writing again.
    await http().patch(`/api/admin/support/${ticketId}`).set('Authorization', support).send({ status: 'resolved' }).expect(200);
    desk = (await http().get('/api/admin/support').query({ status: 'resolved' }).set('Authorization', support)).body;
    expect(desk.tickets.map((t: { id: string }) => t.id)).toEqual([ticketId]);
    await http().post(`/api/support/tickets/${ticketId}/messages`).set('Authorization', seller.auth).send({ kind: 'text', text: 'Any news?' }).expect(200);
    expect((await http().get(`/api/admin/support/${ticketId}`).set('Authorization', support)).body.ticket).toMatchObject({ status: 'open', awaitingStaff: true });
  });

  it('decides a claim once, booking it in the ledger', async () => {
    const decision = { decision: 'approve', amount: lyd(30), payer: 'driver', note: 'Driver signed for it intact' };
    await http().post(`/api/admin/support/${ticketId}/claim`).set('Authorization', support).send(decision).expect(403);
    const sellerBefore = await balance('seller_cash', seller.id);
    const driverBefore = await balance('driver', driver.id);
    const res = (await http().post(`/api/admin/support/${ticketId}/claim`).set('Authorization', finance).send(decision).expect(200)).body;
    expect(res.ticket.claim).toMatchObject({ status: 'approved', amount: lyd(40), approvedAmount: lyd(30), payer: 'driver' });
    expect(await balance('seller_cash', seller.id)).toBe(sellerBefore - lyd(30));
    expect(await balance('driver', driver.id)).toBe(driverBefore + lyd(30));
    expect((await http().post(`/api/admin/support/${ticketId}/claim`).set('Authorization', admin).send({ decision: 'reject', note: 'Changed my mind' }).expect(409)).body.error).toBe('claim_decided');
    const chat = (await http().get(`/api/support/tickets/${ticketId}/messages`).set('Authorization', seller.auth)).body;
    expect(chat.messages.at(-1).text).toContain('30');

    // A second claim on the same order is booked too, from Wasly this time.
    const t2 = (await http().post('/api/support/tickets').set('Authorization', seller.auth).send({ orderId: order.id, category: 'order', text: 'A second item missing', claim: { reason: 'missing_cash', amount: lyd(5) } }).expect(201)).body;
    await http().post(`/api/admin/support/${t2.id}/claim`).set('Authorization', admin).send({ decision: 'approve', amount: lyd(5), payer: 'wasly', note: 'Goodwill' }).expect(200);
    expect(await balance('seller_cash', seller.id)).toBe(sellerBefore - lyd(35));
    const { rows } = await pool.query(`select action from audit_log where action like 'support.claim%' order by created_at`);
    expect(rows.map((r) => r.action)).toEqual(['support.claim', 'support.claim_approve', 'support.claim', 'support.claim_approve']);
  });

  it('takes reports from the tracking page and phone calls from the team', async () => {
    const { trackToken } = (await http().get(`/api/seller/orders/${order.id}`).set('Authorization', seller.auth).expect(200)).body;
    const r = (await http().post(`/api/public/track/${trackToken}/support`).send({ text: 'Driver was rude' }).expect(201)).body;
    expect(r.code).toMatch(/^S-\d+$/);
    for (let i = 0; i < 4; i++) await http().post(`/api/public/track/${trackToken}/support`).send({ text: 'Again' }).expect(201);
    await http().post(`/api/public/track/${trackToken}/support`).send({ text: 'Again' }).expect(429);
    await http().post('/api/public/track/nosuchtoken123/support').send({ text: 'Hello' }).expect(404);

    const call = (await http().post('/api/admin/support').set('Authorization', support).send({ phone: '0930000001', category: 'app', text: 'Called: app logs out' }).expect(201)).body;
    expect(call.ticket).toMatchObject({ opener: { role: 'driver', id: driver.id }, status: 'open', awaitingStaff: false, assignee: { name: 'Sup' } });
    const mine = (await http().get('/api/support/tickets').set('Authorization', driver.auth)).body;
    expect(mine.tickets.map((t: { id: string }) => t.id)).toContain(call.ticket.id);
    // The call note is internal: the driver sees an empty conversation until the team writes.
    expect((await http().get(`/api/support/tickets/${call.ticket.id}/messages`).set('Authorization', driver.auth)).body.messages).toHaveLength(0);
  });
});
