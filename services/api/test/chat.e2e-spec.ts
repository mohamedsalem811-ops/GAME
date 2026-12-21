import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_DISPATCH_SETTINGS, lyd } from '@wasly/shared';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DEV_SMS_LOG_KEY } from '../src/sms/sms-sender';
import { TRIPOLI_SITES } from '../src/pricing/tripoli-draft';
import { DispatchService } from '../src/dispatch/dispatch.service';
import sharp from 'sharp';
import { PushService } from '../src/push/push.service';
import { DEV_PUSH_LOG_KEY } from '../src/push/push-sender';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { signCurrentContract } from './contract-helper';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const site = (nameEn: string) => {
  const s = TRIPOLI_SITES.find((x) => x.nameEn === nameEn)!;
  return { lat: s.lat, lng: s.lng };
};
/** About `m` metres north of a place. */
const north = (p: { lat: number; lng: number }, m: number) => ({ lat: p.lat + m / 111_000, lng: p.lng });

describeDb('chat: seller with driver, driver with recipient (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  let dispatch: DispatchService;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  let admin: string;
  let seller: string;
  const d: Record<string, { auth: string; id: string }> = {};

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

  /** A registered driver, online at a place. */
  async function driver(key: string, phone: string, vehicle: string, at: { lat: number; lng: number }) {
    d[key] = await login(phone, 'driver');
    await pool.query(`update users set status = 'active', name = $2 where id = $1`, [d[key].id, key]);
    await signCurrentContract(pool, d[key].id);
    await pool.query(`update driver_profiles set vehicle_type = $2 where user_id = $1`, [d[key].id, vehicle]);
    await http().put('/api/driver/online').set('Authorization', d[key].auth).send({ online: true }).expect(200);
    await http().post('/api/driver/location').set('Authorization', d[key].auth).send({ ...at, accuracy: 8 }).expect(204);
  }

  const work = async (key: string) => (await http().get('/api/driver/work').set('Authorization', d[key].auth).expect(200)).body;

  async function newOrder(vehicle = 'motorbike', goods = lyd(100)) {
    const [address] = (await http().get('/api/seller/addresses').set('Authorization', seller)).body;
    const res = await http()
      .post('/api/seller/orders')
      .set('Authorization', seller)
      .send({
        pickup: { addressId: address.id },
        drop: { point: site('Ben Ashour') },
        parcel: { size: vehicle === 'car' ? 'suitcase' : 'shoebox' },
        vehicle,
        paymentMethod: 'cash',
        feePayer: 'recipient',
        goodsAmount: goods,
        recipient: { name: 'Sara', phone: '0925551234' },
      });
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body as { id: string; code: string; deliveryCode: string | null };
  }

  /** Offers this order went to, by driver name. */
  async function offeredTo(orderId: string, status?: string) {
    const { rows } = await pool.query(
      `select u.name from order_offers f join users u on u.id = f.driver_id where f.order_id = $1 ${status ? 'and f.status = $2' : ''} order by f.distance_meters`,
      status ? [orderId, status] : [orderId],
    );
    return rows.map((r) => r.name);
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
    // These tests move drivers without reporting where they are; the stop-distance check has its own test.
    await pool.query(`insert into app_settings (key, value) values ('dispatch', '{"stopMaxMeters":0}')`);
    dispatch = app.get(DispatchService);
    admin = (await login('0910000000', 'admin')).auth;
    await http().post('/api/admin/zones/load-draft').set('Authorization', admin).expect(201);
    seller = (await login('0921111111', 'seller')).auth;
    await http().post('/api/seller/addresses').set('Authorization', seller).send({ label: 'Shop', ...site('Dahra') }).expect(201);
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  let jpeg: Buffer;
  async function photo(key: string, kind: string) {
    const res = await http()
      .post('/api/photos')
      .set('Authorization', d[key].auth)
      .field('kind', kind)
      .attach('photo', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' })
      .expect(201);
    return res.body.id as string;
  }
  const step = (key: string, path: string, body: object = {}) =>
    http().post(`/api/driver/job/${path}`).set('Authorization', d[key].auth).send(body);
  const sellerOrder = async (id: string) => (await http().get(`/api/seller/orders/${id}`).set('Authorization', seller).expect(200)).body;

  /** A new order, offered to and accepted by this driver. */
  async function assigned(key: string, goods?: number) {
    const order = await newOrder('motorbike', goods);
    await dispatch.tick();
    const offer = (await work(key)).offer;
    expect(offer?.orderId).toBe(order.id);
    await http().post(`/api/driver/offers/${offer.id}/accept`).set('Authorization', d[key].auth).expect(200);
    return order;
  }



  const sellerChat = (id: string, after?: string) => http().get(`/api/seller/orders/${id}/chat${after ? `?after=${encodeURIComponent(after)}` : ''}`).set('Authorization', seller);
  const driverChat = (key: string, id: string, thread: string) => http().get(`/api/driver/orders/${id}/chat/${thread}`).set('Authorization', d[key].auth);
  const say = (key: string, id: string, thread: string, body: object) => http().post(`/api/driver/orders/${id}/chat/${thread}`).set('Authorization', d[key].auth).send(body);

  it('lets the seller and the driver talk once the driver has the order, with photos, locations and unread counts', async () => {
    jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: '#808080' } }).jpeg().toBuffer();
    await driver('A', '0930000301', 'motorbike', north(site('Dahra'), 500));
    await driver('B', '0930000302', 'motorbike', north(site('Dahra'), 50_000));
    await pool.query(`update users set name = 'Ali Salem' where id = $1`, [d.A.id]);
    const order = await newOrder();

    // No driver yet: nothing to read, and nobody to write to.
    let chat = (await sellerChat(order.id).expect(200)).body;
    expect(chat).toMatchObject({ thread: 'seller_driver', open: false, messages: [] });
    expect((await http().post(`/api/seller/orders/${order.id}/chat`).set('Authorization', seller).send({ kind: 'text', text: 'hi' }).expect(409)).body.error).toBe('chat_closed');

    await dispatch.tick();
    const offer = (await work('A')).offer;
    await http().post(`/api/driver/offers/${offer.id}/accept`).set('Authorization', d.A.auth).expect(200);
    await http().post('/api/push/token').set('Authorization', d.A.auth).send({ token: 'ExponentPushToken[chat-test-A]', app: 'driver', platform: 'android' }).expect(204);

    chat = (await http().post(`/api/seller/orders/${order.id}/chat`).set('Authorization', seller).send({ kind: 'text', text: '  الطرد جاهز  ' }).expect(200)).body;
    expect(chat.open).toBe(true);
    expect(chat.other).toEqual({ role: 'driver', name: 'Ali' });
    expect(chat.messages).toHaveLength(1);
    expect(chat.messages[0]).toMatchObject({ from: 'seller', mine: true, kind: 'text', text: 'الطرد جاهز' });
    await http().post(`/api/seller/orders/${order.id}/chat`).set('Authorization', seller).send({ kind: 'text', text: '' }).expect(400);

    // The driver hears about it, and sees a badge until they open the conversation.
    await app.get(PushService).idle();
    expect((await work('A')).job.unread).toEqual({ seller_driver: 1 });
    const theirs = (await driverChat('A', order.id, 'seller_driver').expect(200)).body;
    expect(theirs.messages[0]).toMatchObject({ from: 'seller', mine: false });
    expect((await work('A')).job.unread).toEqual({});
    // Another driver can't read it.
    await driverChat('B', order.id, 'seller_driver').expect(404);

    // A photo and a location back.
    const up = await http().post('/api/photos').set('Authorization', d.A.auth).field('kind', 'chat').attach('photo', jpeg, { filename: 'p.jpg', contentType: 'image/jpeg' }).expect(201);
    await say('A', order.id, 'seller_driver', { kind: 'photo', photoId: up.body.id, text: 'هذا؟' }).expect(200);
    // The same photo can't be sent twice, or by someone else.
    expect((await say('A', order.id, 'seller_driver', { kind: 'photo', photoId: up.body.id }).expect(422)).body.error).toBe('invalid_photo');
    const last = (await say('A', order.id, 'seller_driver', { kind: 'location', lat: 32.88, lng: 13.19 }).expect(200)).body;
    expect(last.messages).toHaveLength(1);

    expect((await http().get(`/api/seller/orders/${order.id}/live`).set('Authorization', seller).expect(200)).body.unread).toBe(2);
    chat = (await sellerChat(order.id).expect(200)).body;
    expect(chat.messages.map((m: { kind: string }) => m.kind)).toEqual(['text', 'photo', 'location']);
    expect(chat.messages[1].photo.url).toContain('/api/photos/');
    expect(chat.messages[1].text).toBe('هذا؟');
    expect(chat.messages[2].location).toEqual({ lat: 32.88, lng: 13.19 });
    expect((await http().get(`/api/seller/orders/${order.id}/live`).set('Authorization', seller).expect(200)).body.unread).toBe(0);
    // Polling with `after` returns only what is new.
    expect((await sellerChat(order.id, chat.messages[2].at).expect(200)).body.messages).toEqual([]);
    // Chat photos stay in the chat, not in the order's photos.
    expect((await sellerOrder(order.id)).photos).toEqual([]);

    // The push to the driver carried the message.
    const pushes = (await kv.list(DEV_PUSH_LOG_KEY)).map((e) => JSON.parse(e));
    expect(JSON.stringify(pushes)).toContain('الطرد جاهز');
  });

  it('lets the recipient talk to the driver from the tracking link, but not send photos, and closes after delivery', async () => {
    const order = (await http().get('/api/seller/orders?limit=1').set('Authorization', seller).expect(200)).body.orders[0];
    const token = (await sellerOrder(order.id)).trackToken;
    let t = (await http().get(`/api/public/track/${token}`).expect(200)).body;
    expect(t.chatOpen).toBe(true);

    const sent = (await http().post(`/api/public/track/${token}/chat`).send({ kind: 'text', text: 'أنا نازل' }).expect(200)).body;
    expect(sent.thread).toBe('driver_recipient');
    expect(sent.other).toEqual({ role: 'driver', name: 'Ali' });
    await http().post(`/api/public/track/${token}/chat`).send({ kind: 'photo', photoId: '00000000-0000-0000-0000-000000000000' }).expect(400);

    expect((await work('A')).job.unread).toEqual({ driver_recipient: 1 });
    await say('A', order.id, 'driver_recipient', { kind: 'text', text: 'وصلت، أنا تحت' }).expect(200);
    t = (await http().get(`/api/public/track/${token}`).expect(200)).body;
    expect(t.chatUnread).toBe(1);
    const theirs = (await http().get(`/api/public/track/${token}/chat`).expect(200)).body;
    expect(theirs.messages.map((m: { from: string; mine: boolean }) => [m.from, m.mine])).toEqual([['recipient', true], ['driver', false]]);
    expect((await http().get(`/api/public/track/${token}`).expect(200)).body.chatUnread).toBe(0);

    // The seller's conversation never shows the recipient's, and staff see both.
    expect((await sellerChat(order.id).expect(200)).body.messages.every((m: { from: string }) => m.from !== 'recipient')).toBe(true);
    const staff = (await http().get(`/api/admin/orders/${order.id}/chat`).set('Authorization', admin).expect(200)).body;
    expect(staff.map((c: { thread: string; messages: unknown[] }) => [c.thread, c.messages.length])).toEqual([['seller_driver', 3], ['driver_recipient', 2]]);

    // Delivered: kept, but read-only.
    await step('A', 'picked-up', { photoIds: [await photo('A', 'pickup')] }).expect(200);
    await step('A', 'delivered', { photoIds: [], cashConfirmed: true }).expect(200);
    const closed = (await sellerChat(order.id).expect(200)).body;
    expect(closed.open).toBe(false);
    expect(closed.messages).toHaveLength(3);
    expect((await http().post(`/api/public/track/${token}/chat`).send({ kind: 'text', text: 'شكرًا' }).expect(409)).body.error).toBe('chat_closed');
    await say('A', order.id, 'seller_driver', { kind: 'text', text: 'تم' }).expect(409);
    // The driver can still read the history.
    await driverChat('A', order.id, 'seller_driver').expect(200);
  });

  /** A test tone, recorded the way a browser (webm) or a phone (m4a) would send it. */
  function tone(seconds: number, format: 'webm' | 'm4a') {
    const out = join(filesDir, `tone-${seconds}.${format}`);
    const codec = format === 'webm' ? ['-c:a', 'libopus'] : ['-c:a', 'aac'];
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `sine=frequency=440:duration=${seconds}`, ...codec, out]);
    return readFileSync(out);
  }

  it('carries voice notes from the apps, the tracking page and the pin page, cut at 30 seconds, playable with byte ranges', async () => {
    const order = await assigned('A');
    const pinToken = 'pinVoiceToken1234';
    await pool.query(`update orders set location_token = $2 where id = $1`, [order.id, pinToken]);
    const short = tone(3, 'webm');

    // The recipient leaves directions on the pin page; they land in the driver's conversation with them.
    const pin = (await http().post(`/api/public/locate/${pinToken}/voice`).attach('audio', short, { filename: 'v.webm', contentType: 'audio/webm' }).expect(200)).body;
    expect(pin.seconds).toBeGreaterThan(2.5);
    expect(pin.seconds).toBeLessThan(3.5);
    expect((await work('A')).job.unread).toEqual({ driver_recipient: 1 });
    const heard = (await driverChat('A', order.id, 'driver_recipient').expect(200)).body.messages;
    expect(heard.map((m: { from: string; kind: string }) => [m.from, m.kind])).toEqual([['recipient', 'voice']]);

    // Plays everywhere: one format, and parts of the file on request (Safari asks for those).
    const url = new URL(heard[0].voice.url);
    const whole = await http().get(url.pathname + url.search).expect(200);
    expect(whole.headers['content-type']).toBe('audio/mp4');
    const head = await http().get(url.pathname + url.search).set('Range', 'bytes=0-99').expect(206);
    expect(head.headers['content-range']).toBe(`bytes 0-99/${whole.body.length}`);
    expect(head.body.length).toBe(100);
    await http().get(url.pathname + url.search.replace(/s=[^&]+/, 's=wrong')).expect(404);

    // Longer than allowed is cut, not refused; garbage is refused.
    const long = (await http()
      .post(`/api/driver/orders/${order.id}/chat/seller_driver/voice`)
      .set('Authorization', d.A.auth)
      .attach('audio', tone(40, 'm4a'), { filename: 'v.m4a', contentType: 'audio/m4a' })
      .expect(200)).body;
    expect(long.messages.at(-1).voice.seconds).toBeLessThanOrEqual(30);
    expect(long.messages.at(-1).voice.seconds).toBeGreaterThan(29);
    const bad = await http().post(`/api/seller/orders/${order.id}/chat/voice`).set('Authorization', seller).attach('audio', Buffer.from('not audio'), 'v.m4a').expect(422);
    expect(bad.body.error).toBe('invalid_voice');
    await http().post(`/api/seller/orders/${order.id}/chat/voice`).set('Authorization', seller).attach('audio', short, 'v.webm').expect(200);
    expect((await work('A')).job.unread).toEqual({ seller_driver: 1 });

    // From the tracking page too.
    const token = (await sellerOrder(order.id)).trackToken;
    const sent = (await http().post(`/api/public/track/${token}/chat/voice`).attach('audio', short, 'v.webm').expect(200)).body;
    expect(sent.messages.at(-1)).toMatchObject({ from: 'recipient', kind: 'voice', mine: true });
  });

  it('keeps one shop voice note for the driver, cut at 20 seconds, until pickup', async () => {
    await pool.query(`update orders set status = 'cancelled' where status in ('pending', 'assigned', 'picked_up')`);
    const order = await assigned('A');
    const first = (await http().post(`/api/seller/orders/${order.id}/note-voice`).set('Authorization', seller).attach('audio', tone(25, 'm4a'), 'v.m4a').expect(200)).body;
    expect(first.seconds).toBeLessThanOrEqual(20);
    expect(first.seconds).toBeGreaterThan(19);
    const second = (await http().post(`/api/seller/orders/${order.id}/note-voice`).set('Authorization', seller).attach('audio', tone(3, 'webm'), 'v.webm').expect(200)).body;
    expect(second.seconds).toBeLessThan(4);
    const job = (await http().get('/api/driver/work').set('Authorization', d.A.auth).expect(200)).body.job;
    expect(job.noteVoice.seconds).toBe(second.seconds);
    await http().get(new URL(job.noteVoice.url).pathname + new URL(job.noteVoice.url).search).expect(200);
    // Only the shop that owns the order, and only before pickup.
    await http().post(`/api/seller/orders/${order.id}/note-voice`).set('Authorization', d.A.auth).attach('audio', tone(3, 'webm'), 'v.webm').expect(403);
    await pool.query(`update orders set status = 'picked_up' where id = $1`, [order.id]);
    await http().post(`/api/seller/orders/${order.id}/note-voice`).set('Authorization', seller).attach('audio', tone(3, 'webm'), 'v.webm').expect(409);
    await pool.query(`update orders set status = 'cancelled' where id = $1`, [order.id]);
  });
});
