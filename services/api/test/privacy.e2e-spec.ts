import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { lyd } from '@wasly/shared';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DEV_SMS_LOG_KEY } from '../src/sms/sms-sender';
import { TRIPOLI_SITES } from '../src/pricing/tripoli-draft';
import { PrivacyService } from '../src/privacy/privacy.service';
import { signCurrentContract } from './contract-helper';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const site = (nameEn: string) => {
  const s = TRIPOLI_SITES.find((x) => x.nameEn === nameEn)!;
  return { lat: s.lat, lng: s.lng };
};

describeDb('privacy: account deletion and keeping data only as long as needed (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  type Who = { auth: string; id: string };
  let admin: Who;
  let jpeg: Buffer;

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

  async function order(seller: Who) {
    const list = (await http().get('/api/seller/addresses').set('Authorization', seller.auth)).body;
    const address = (Array.isArray(list) ? list : list.addresses)[0] ?? (await http().post('/api/seller/addresses').set('Authorization', seller.auth).send({ label: 'Shop', ...site('Dahra') }).expect(201)).body;
    return (
      await http()
        .post('/api/seller/orders')
        .set('Authorization', seller.auth)
        .send({ pickup: { addressId: address.id }, drop: { point: site('Ben Ashour') }, parcel: { size: 'shoebox' }, vehicle: 'motorbike', paymentMethod: 'cash', feePayer: 'seller', goodsAmount: lyd(20), recipient: { name: 'Sara', phone: '0925551234' } })
        .expect(201)
    ).body as { id: string };
  }

  async function photo(who: Who, kind: string) {
    return (await http().post('/api/photos').set('Authorization', who.auth).field('kind', kind).attach('photo', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' }).expect(201)).body as { id: string };
  }
  const fileOf = async (photoId: string) => join(filesDir, (await pool.query('select storage_key from photos where id = $1', [photoId])).rows[0].storage_key);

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
    jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#808080' } }).jpeg().toBuffer();
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  it('a seller asks from the app: recorded once, and the office gets one ticket', async () => {
    const seller = await login('0921111111', 'seller');
    const first = (await http().post('/api/me/delete-request').set('Authorization', seller.auth).send({ reason: 'Closing my shop' }).expect(200)).body;
    const again = (await http().post('/api/me/delete-request').set('Authorization', seller.auth).send({}).expect(200)).body;
    expect(again.requestedAt).toBe(first.requestedAt);
    const tickets = (await pool.query(`select category, subject from support_tickets where user_id = $1`, [seller.id])).rows;
    expect(tickets).toHaveLength(1);
    expect(tickets[0].category).toBe('account');
    // Staff can't ask on someone's behalf through this route.
    expect((await http().post('/api/me/delete-request').set('Authorization', admin.auth).send({})).status).toBe(403);
  });

  it('is refused while an order is open, and while money is owed', async () => {
    const seller = await login('0921111112', 'seller');
    const o = await order(seller);
    const open = await http().post(`/api/admin/people/${seller.id}/delete`).set('Authorization', admin.auth);
    expect(open.status).toBe(409);
    expect(open.body.error).toBe('has_active_orders');
    // The order is done, but Wasly still owes the seller.
    await pool.query(`update orders set status = 'delivered', delivered_at = now() where id = $1`, [o.id]);
    const tx = '00000000-0000-4000-8000-0000000000aa';
    await pool.query(`insert into ledger_entries (tx_id, account, party_id, kind, amount) values ($1, 'seller_cash', $2, 'adjustment', 5000), ($1, 'revenue', null, 'adjustment', -5000)`, [tx, seller.id]);
    const owed = await http().post(`/api/admin/people/${seller.id}/delete`).set('Authorization', admin.auth);
    expect(owed.status).toBe(409);
    expect(owed.body).toMatchObject({ error: 'balance_not_settled', balances: { seller_cash: 5000 } });
    // Only the office can delete, not other staff.
    await http().post('/api/admin/staff').set('Authorization', admin.auth).send({ phone: '0910000005', role: 'dispatcher' }).expect(201);
    const dispatcher = await login('0910000005', 'admin');
    expect((await http().post(`/api/admin/people/${seller.id}/delete`).set('Authorization', dispatcher.auth)).status).toBe(403);
  });

  it('erases a settled seller: details gone, signed out, orders and money records kept', async () => {
    const seller = await login('0921111113', 'seller');
    const o = await order(seller);
    await pool.query(`update orders set status = 'delivered', delivered_at = now() where id = $1`, [o.id]);
    await http().patch('/api/seller/profile').set('Authorization', seller.auth).send({ shopName: 'Sara Shoes', sellerType: 'social' });
    const res = await http().post(`/api/admin/people/${seller.id}/delete`).set('Authorization', admin.auth).expect(200);
    expect(res.body.deletedAt).toBeTruthy();

    const u = (await pool.query(`select phone, name, status, deleted_at from users where id = $1`, [seller.id])).rows[0];
    expect(u.phone).toBe(`deleted:${seller.id}`);
    expect(u.name).toBeNull();
    expect(u.deleted_at).not.toBeNull();
    expect((await pool.query(`select shop_name from seller_profiles where user_id = $1`, [seller.id])).rows[0].shop_name).toBeNull();
    expect((await pool.query(`select count(*)::int n from pickup_addresses where seller_id = $1`, [seller.id])).rows[0].n).toBe(0);
    expect((await pool.query(`select count(*)::int n from orders where id = $1`, [o.id])).rows[0].n).toBe(1);
    expect((await pool.query(`select count(*)::int n from audit_log where action = 'account.delete' and target_id = $1`, [seller.id])).rows[0].n).toBe(1);
    // The old sign-in stops working at once; the same phone can start afresh as a new account.
    expect((await http().get('/api/seller/orders').set('Authorization', seller.auth)).status).toBe(401);
    const fresh = await login('0921111113', 'seller');
    expect(fresh.id).not.toBe(seller.id);
  });

  it("erases a driver's papers but keeps the signed contract", async () => {
    const driver = await login('0930000201', 'driver');
    await pool.query(`update users set status = 'active' where id = $1`, [driver.id]);
    await signCurrentContract(pool, driver.id);
    // The office takes these at registration; here they are made directly.
    const idCard = await photo(driver, 'pickup');
    const signature = await photo(driver, 'pickup');
    await pool.query(`update photos set driver_id = $1, kind = 'id_card' where id = $2`, [driver.id, idCard.id]);
    await pool.query(`update photos set driver_id = $1, kind = 'signature' where id = $2`, [driver.id, signature.id]);
    await pool.query(`insert into driver_contracts (driver_id, version, text_ar, signature_photo_id) values ($1, 1, 'عقد', $2)`, [driver.id, signature.id]);
    await pool.query(`update driver_profiles set national_id = '119900112233', plate = '5-12345' where user_id = $1`, [driver.id]);
    const idFile = await fileOf(idCard.id);
    expect(existsSync(idFile)).toBe(true);

    await http().post(`/api/admin/people/${driver.id}/delete`).set('Authorization', admin.auth).expect(200);
    expect((await pool.query(`select national_id, plate from driver_profiles where user_id = $1`, [driver.id])).rows[0]).toEqual({ national_id: null, plate: null });
    expect((await pool.query(`select id from photos where id = $1`, [idCard.id])).rows).toHaveLength(0);
    expect(existsSync(idFile)).toBe(false);
    expect((await pool.query(`select id from photos where id = $1`, [signature.id])).rows).toHaveLength(1);
  });

  it('erases chats, voice notes and photos once an order has been over long enough, unless a ticket is open', async () => {
    const seller = await login('0921111114', 'seller');
    const [oldOrder, disputed, recent] = [await order(seller), await order(seller), await order(seller)];
    const photos: Record<string, string> = {};
    for (const [name, o] of Object.entries({ oldOrder, disputed, recent })) {
      const p = await photo(seller, 'parcel');
      photos[name] = p.id;
      await pool.query(`update photos set order_id = $1 where id = $2`, [o.id, p.id]);
      await pool.query(`insert into messages (order_id, thread, from_role, kind, text) values ($1, 'seller_driver', 'seller', 'text', 'Call me at the door')`, [o.id]);
    }
    const longAgo = new Date(Date.now() - 200 * 86_400_000);
    await pool.query(`update orders set status = 'delivered', delivered_at = $2 where id = any($1)`, [[oldOrder.id, disputed.id], longAgo]);
    await pool.query(`update orders set status = 'delivered', delivered_at = now() where id = $1`, [recent.id]);
    await http().post('/api/support/tickets').set('Authorization', seller.auth).send({ orderId: disputed.id, category: 'order', text: 'The parcel arrived broken' }).expect(201);
    const oldFile = await fileOf(photos.oldOrder);

    const swept = await app.get(PrivacyService).sweep();
    expect(swept).toEqual({ messages: 1, photos: 1, recipients: 0 });
    expect(existsSync(oldFile)).toBe(false);
    const left = (await pool.query(`select order_id from messages`)).rows.map((r) => r.order_id).sort();
    expect(left).toEqual([disputed.id, recent.id].sort());

    // After a year the recipient's details go too; the order and its money stay.
    const yearAgo = new Date(Date.now() - 400 * 86_400_000);
    await pool.query(`update orders set delivered_at = $2 where id = $1`, [oldOrder.id, yearAgo]);
    expect(await app.get(PrivacyService).sweep()).toEqual({ messages: 0, photos: 0, recipients: 1 });
    const erased = (await pool.query(`select recipient_name, recipient_phone, drop_lat, status from orders where id = $1`, [oldOrder.id])).rows[0];
    expect(erased).toEqual({ recipient_name: '—', recipient_phone: 'erased', drop_lat: null, status: 'delivered' });
    expect((await pool.query(`select recipient_phone from orders where id = $1`, [recent.id])).rows[0].recipient_phone).not.toBe('erased');
    expect((await app.get(PrivacyService).sweep()).recipients).toBe(0);

    // The super admin can keep things longer.
    const longer = { mediaDays: 365, chatDays: 365, recipientDays: 730 };
    await http().put('/api/admin/settings/privacy').set('Authorization', admin.auth).send(longer).expect(200);
    expect((await http().get('/api/admin/settings/privacy').set('Authorization', admin.auth)).body).toEqual(longer);
    await http().put('/api/admin/settings/privacy').set('Authorization', admin.auth).send({ ...longer, mediaDays: 1 }).expect(400);
    // The public policy page reads the same numbers, without logging in.
    expect((await http().get('/api/public/privacy').expect(200)).body).toMatchObject(longer);
  });
});
