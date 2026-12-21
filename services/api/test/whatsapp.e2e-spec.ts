import 'reflect-metadata';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { createHmac } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_FEATURE_SETTINGS, DEFAULT_WHATSAPP_SETTINGS } from '@wasly/shared';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DEV_SMS_LOG_KEY } from '../src/sms/sms-sender';
import { TRIPOLI_SITES } from '../src/pricing/tripoli-draft';
import { PayoutBatchesService } from '../src/money/payout-batches.service';
import { TrackingService } from '../src/orders/tracking.service';
import { WhatsappClient } from '../src/whatsapp/whatsapp-client';
import { WhatsappService } from '../src/whatsapp/whatsapp.service';
import { ALL_TEMPLATES, templateRequest } from '../src/whatsapp/templates';
import { keepWebhookBody } from '../src/whatsapp/whatsapp.controller';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const site = (nameEn: string) => {
  const s = TRIPOLI_SITES.find((x) => x.nameEn === nameEn)!;
  return { lat: s.lat, lng: s.lng };
};
const SECRET = 'app-secret-for-tests';
const VERIFY = 'verify-token-for-tests';

describe('WhatsApp templates follow Meta’s rules', () => {
  it.each(ALL_TEMPLATES.map((t) => [t.name, t] as const))('%s', (_, t) => {
    expect(t.name).toMatch(/^[a-z0-9_]+$/);
    expect(t.body.length).toBeLessThanOrEqual(1024);
    expect(t.body).not.toMatch(/^\s*\{\{|\}\}\s*$/);
    const vars = [...t.body.matchAll(/\{\{(\d+)\}\}/g)].map((m) => Number(m[1]));
    expect(vars).toEqual(vars.map((_v, i) => i + 1));
    expect(t.sample).toHaveLength(vars.length);
    for (const b of [...(t.quick ?? []), ...(t.link ? [t.link.text] : [])]) expect(b.length).toBeLessThanOrEqual(25);
    const req = templateRequest(t, 'https://wasl.com.ly', 'h');
    for (const c of req.components) if (c.type === 'FOOTER') expect((c as { text: string }).text.length).toBeLessThanOrEqual(60);
  });
});

describeDb('WhatsApp: sending, the text instead, replies, opting out (e2e)', () => {
  let app: NestExpressApplication;
  let pool: Pool;
  let tracking: TrackingService;
  let whatsapp: WhatsappService;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  let admin: string;
  let shop: string;
  let addressId: string;

  /** Meta, as far as our server can tell. */
  type Sent = { to: string; type: string; template?: { name: string; components: { type: string; parameters: { text?: string; payload?: string }[] }[] }; interactive?: { type: string; action?: { sections?: { rows: { id: string; title: string }[] }[] } }; text?: { body: string } };
  let sent: Sent[] = [];
  let created: string[] = [];
  let refuse: number | null = null;
  let voice: Buffer;
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const meta = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    if (url.endsWith('/555/messages')) {
      if (refuse) return json({ error: { code: refuse, message: 'refused' } }, 400);
      sent.push(JSON.parse(String(init!.body)));
      return json({ messages: [{ id: `wamid.${sent.length}.${Date.now()}` }] });
    }
    if (url.includes('/777/message_templates') && init?.method === 'POST') {
      created.push(JSON.parse(String(init.body)).name);
      return json({ id: '1', status: 'PENDING' });
    }
    if (url.includes('/777/message_templates')) return json({ data: created.map((name) => ({ name, language: 'ar', status: 'APPROVED', rejected_reason: 'NONE' })) });
    if (url.includes('pricing_analytics')) return json({ currency: 'USD', pricing_analytics: { data: [{ data_points: [{ cost: 0.12, volume: 10 }, { cost: 0.03, volume: 2 }] }] } });
    if (url.endsWith('/og.png')) return new Response(new Uint8Array([1, 2, 3]));
    if (url.includes('/888/uploads')) return json({ id: 'upload:1' });
    if (url.endsWith('/upload:1')) return json({ h: '4::handle' });
    if (url.endsWith('/media-1')) return json({ url: 'https://lookaside.fbsbx.com/voice', file_size: String(voice.length) });
    if (url === 'https://lookaside.fbsbx.com/voice') return new Response(new Uint8Array(voice));
    if (url.endsWith('/media-bad')) return json({ url: 'https://evil.example/voice' });
    throw new Error(`unexpected call: ${url}`);
  }) as typeof fetch;

  async function login(phone: string, appName: string): Promise<string> {
    const e164 = `+218${phone.slice(1)}`;
    await http().post('/api/auth/otp/request').send({ phone, app: appName }).expect(200);
    const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
    const code = entries.reverse().find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
    const res = await http().post('/api/auth/otp/verify').send({ phone, app: appName, code }).expect(200);
    if (appName === 'seller') await http().post('/api/me/terms').set('Authorization', `Bearer ${res.body.accessToken}`).send({ version: 1 }).expect(200);
    return `Bearer ${res.body.accessToken}`;
  }
  const texts = async (phone: string) => (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e)).filter((e: { phone: string }) => e.phone === `+218${phone.slice(1)}`).length;
  const features = (on: string[]) =>
    http()
      .put('/api/admin/settings/features')
      .set('Authorization', admin)
      .send({ ...DEFAULT_FEATURE_SETTINGS, switches: { ...DEFAULT_FEATURE_SETTINGS.switches, ...Object.fromEntries(on.map((k) => [k, { mode: 'everyone', chosen: [] }])) } })
      .expect(200);
  async function order(phone: string, drop: object = { askRecipient: true }) {
    const r = await http()
      .post('/api/seller/orders')
      .set('Authorization', shop)
      .send({ pickup: { addressId }, drop, parcel: { size: 'shoebox', pieces: 1 }, vehicle: 'motorbike', paymentMethod: 'prepaid', feePayer: 'seller', goodsAmount: 0, recipient: { name: 'Sara', phone } })
      .expect(201);
    return r.body.id as string;
  }
  const row = async (id: string) => (await pool.query('select * from orders where id = $1', [id])).rows[0];
  const lastMessage = async (phone: string) => (await pool.query('select * from whatsapp_messages where phone = $1 order by created_at desc limit 1', [`+218${phone.slice(1)}`])).rows[0];
  const remind = () => tracking.sendPinReminders(1, new Date(Date.now() + 2 * 60_000));

  function hook(value: object, field = 'messages', secret = SECRET) {
    const body = JSON.stringify({ object: 'whatsapp_business_account', entry: [{ id: '777', changes: [{ value: { messaging_product: 'whatsapp', metadata: { phone_number_id: '555' }, ...value }, field }] }] });
    return http().post('/api/whatsapp/webhook').set('Content-Type', 'application/json').set('X-Hub-Signature-256', `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`).send(body);
  }
  let n = 0;
  const says = (phone: string, m: object) => hook({ messages: [{ from: `218${phone.slice(1)}`, from_user_id: `LY.${phone}`, id: `in.${++n}`, timestamp: '1', ...m }] }).expect(200);
  const status = (id: string, s: string, extra: object = {}) => hook({ statuses: [{ id, status: s, timestamp: '1', ...extra }] }).expect(200);

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });
    await pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    const config = loadConfig({
      NODE_ENV: 'test', DATABASE_URL, REDIS_URL: 'redis://unused:6379', JWT_ACCESS_SECRET: 'a'.repeat(32), SUPER_ADMIN_PHONE: '0910000000', FILES_DIR: filesDir,
      WHATSAPP_PHONE_NUMBER_ID: '555', WHATSAPP_ACCOUNT_ID: '777', WHATSAPP_APP_ID: '888', WHATSAPP_ACCESS_TOKEN: 'token', WHATSAPP_APP_SECRET: SECRET, WHATSAPP_VERIFY_TOKEN: VERIFY,
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config, kv)] }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    keepWebhookBody(app);
    app.setGlobalPrefix('api');
    await app.init();
    app.get(WhatsappClient).fetchFn = meta;
    tracking = app.get(TrackingService);
    whatsapp = app.get(WhatsappService);
    const ogg = join(filesDir, 'v.ogg');
    execFileSync('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-c:a', 'libopus', ogg]);
    voice = readFileSync(ogg);
    admin = await login('0910000000', 'admin');
    await http().post('/api/admin/zones/load-draft').set('Authorization', admin).expect(201);
    shop = await login('0921800001', 'seller');
    addressId = (await http().post('/api/seller/addresses').set('Authorization', shop).send({ label: 'Shop', ...site('Dahra') }).expect(201)).body.id;
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  it('answers Meta’s check only with the right token, and refuses a bad signature', async () => {
    const q = { 'hub.mode': 'subscribe', 'hub.challenge': '12345' };
    expect((await http().get('/api/whatsapp/webhook').query({ ...q, 'hub.verify_token': VERIFY }).expect(200)).text).toBe('12345');
    await http().get('/api/whatsapp/webhook').query({ ...q, 'hub.verify_token': 'wrong' }).expect(401);
    const value = { messages: [{ from: '218925570000', id: 'in.bad', type: 'text', text: { body: 'إيقاف' } }] };
    await hook(value, 'messages', 'another-secret').expect(401);
    await http().post('/api/whatsapp/webhook').send(value).expect(401);
    expect((await pool.query('select count(*)::int n from whatsapp_opt_outs')).rows[0].n).toBe(0);
    // Every other address still reads JSON as before.
    await http().post('/api/auth/otp/verify').send({}).expect(400);
  });

  it('stays on text messages until the feature is on and the template is approved', async () => {
    const phone = '0925570001';
    await order(phone);
    await remind();
    expect(sent).toHaveLength(0);
    expect(await texts(phone)).toBe(1);
    await features(['whatsapp']);
    await order(phone);
    await remind();
    expect(sent).toHaveLength(0);
    expect(await texts(phone)).toBe(2);
  });

  it('submits the templates and shows where they stand; Meta can pause one later', async () => {
    const v = (await http().post('/api/admin/whatsapp/templates').set('Authorization', admin).expect(200)).body;
    expect(created.sort()).toEqual(ALL_TEMPLATES.map((t) => t.name).sort());
    expect(v.templates.every((t: { status: string }) => t.status === 'APPROVED')).toBe(true);
    expect(JSON.stringify(v)).not.toContain(SECRET);
    await hook({ event: 'PAUSED', message_template_name: 'wasly_ready_v1', reason: 'NONE' }, 'message_template_status_update').expect(200);
    const after = (await http().get('/api/admin/whatsapp').set('Authorization', admin).expect(200)).body;
    expect(after.templates.find((t: { name: string }) => t.name === 'wasly_ready_v1').status).toBe('PAUSED');
    await http().get('/api/admin/whatsapp').set('Authorization', shop).expect(403);
  });

  it('sends the text after the set minutes without "delivered", once, and none when it arrived', async () => {
    const late = '0925570002';
    const fine = '0925570003';
    await order(late);
    await order(fine);
    await remind();
    expect(sent).toHaveLength(2);
    expect(sent[0].template!.name).toBe('wasly_location_v1');
    expect(await texts(late)).toBe(0);
    await status((await lastMessage(fine)).wamid, 'delivered');
    expect(await whatsapp.fallbacks(new Date(Date.now() + 60_000))).toBe(0);
    expect(await whatsapp.fallbacks(new Date(Date.now() + 3 * 60_000))).toBe(1);
    expect(await whatsapp.fallbacks(new Date(Date.now() + 3 * 60_000))).toBe(0);
    expect(await texts(late)).toBe(1);
    expect(await texts(fine)).toBe(0);
    expect((await lastMessage(late)).fallback_text).toBeNull();
  });

  it('sends the text at once when the number has no WhatsApp, and remembers it', async () => {
    const phone = '0925570004';
    await order(phone);
    await remind();
    await status((await lastMessage(phone)).wamid, 'failed', { errors: [{ code: 131026 }] });
    expect(await texts(phone)).toBe(1);
    const before = sent.length;
    await order(phone);
    await remind();
    expect(sent).toHaveLength(before);
    expect(await texts(phone)).toBe(2);
    // Meta refusing the call itself does the same.
    const other = '0925570005';
    refuse = 131026;
    await order(other);
    await remind();
    refuse = null;
    expect(await texts(other)).toBe(1);
  });

  it('a shared location inside the zones moves the order on; outside, it says so; a repeat does nothing', async () => {
    const phone = '0925570006';
    const id = await order(phone);
    await remind();
    await says(phone, { type: 'button', button: { text: 'أرسل موقعي', payload: 'أرسل موقعي' }, context: { id: (await lastMessage(phone)).wamid } });
    expect(sent.at(-1)!.interactive!.type).toBe('location_request_message');
    await says(phone, { type: 'location', location: { latitude: 25.0, longitude: 10.0 } });
    expect((await row(id)).status).toBe('awaiting_location');
    expect(sent.at(-1)!.text!.body).toContain('خارج مناطق');
    const home = site('Ben Ashour');
    const m = { type: 'location', id: 'in.same', location: { latitude: home.lat, longitude: home.lng } };
    await says(phone, m);
    const o = await row(id);
    expect(o.status).toBe('pending');
    expect(o.drop_lat).toBeCloseTo(home.lat, 5);
    expect(sent.at(-1)!.text!.body).toContain('وصلنا موقعك');
    const count = sent.length;
    await says(phone, m);
    expect(sent).toHaveLength(count);
    // The text is not sent once the customer has answered.
    await whatsapp.fallbacks(new Date(Date.now() + 5 * 60_000));
    expect(await texts(phone)).toBe(0);
  });

  it('one customer’s reply never touches another customer’s order', async () => {
    const id = await order('0925570007');
    await remind();
    const theirs = (await lastMessage('0925570007')).wamid;
    const home = site('Ben Ashour');
    await says('0925570099', { type: 'location', location: { latitude: home.lat, longitude: home.lng }, context: { id: theirs } });
    expect((await row(id)).status).toBe('awaiting_location');
  });

  it('"same as last time" uses the saved place', async () => {
    await features(['whatsapp', 'savedPlaces']);
    const phone = '0925570008';
    const home = site('Ben Ashour');
    await pool.query(`insert into saved_places (phone, name, lat, lng) values ($1, 'البيت', $2, $3)`, [`+218${phone.slice(1)}`, home.lat, home.lng]);
    const id = await order(phone);
    await remind();
    expect(sent.at(-1)!.template!.name).toBe('wasly_location_saved_v1');
    await says(phone, { type: 'button', button: { text: 'نفس المرة الماضية', payload: 'نفس المرة الماضية' } });
    const o = await row(id);
    expect(o.status).toBe('pending');
    expect(o.drop_place_id).not.toBeNull();
    expect(sent.at(-1)!.text!.body).toContain('البيت');
  });

  it('"tomorrow" offers hours, and choosing one confirms the area order with its time', async () => {
    await features(['whatsapp', 'deliveryWindows']);
    const phone = '0925570009';
    const id = await order(phone);
    await pool.query(`update orders set drop_zone_id = pickup_zone_id, quote = (select quote from orders where quote is not null limit 1) where id = $1`, [id]);
    await remind();
    expect(sent.at(-1)!.template!.name).toBe('wasly_ready_windows_v1');
    await says(phone, { type: 'button', button: { text: 'بكرة', payload: 'بكرة' } });
    const rows = sent.at(-1)!.interactive!.action!.sections![0].rows;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.length).toBeLessThanOrEqual(10);
    for (const r of rows) expect(r.title.length).toBeLessThanOrEqual(24);
    await says(phone, { type: 'interactive', interactive: { type: 'list_reply', list_reply: { id: rows[0].id, title: rows[0].title } } });
    const o = await row(id);
    expect(o.status).toBe('pending');
    expect(o.window_kind).toBe('slot');
    expect(o.window_by).toBe('customer');
  });

  it('text and voice go to one support request for the order, and the answer goes back on WhatsApp', async () => {
    const phone = '0925570010';
    const id = await order(phone);
    await remind();
    await says(phone, { type: 'text', text: { body: 'الجرس لا يعمل' } });
    await says(phone, { type: 'audio', audio: { id: 'media-1', voice: true } });
    await says(phone, { type: 'audio', audio: { id: 'media-bad', voice: true } });
    const tickets = (await pool.query('select * from support_tickets where order_id = $1', [id])).rows;
    expect(tickets).toHaveLength(1);
    const d = (await http().get(`/api/admin/support/${tickets[0].id}`).set('Authorization', admin).expect(200)).body;
    expect(d.ticket.whatsappUntil).not.toBeNull();
    expect(d.chat.messages.map((m: { kind: string }) => m.kind)).toEqual(['text', 'voice', 'text']);
    const r = (await http().post(`/api/admin/support/${tickets[0].id}/messages`).set('Authorization', admin).send({ kind: 'text', text: 'سنتصل بك', internal: false })).body;
    expect(r.whatsappSent).toBe(true);
    expect(sent.at(-1)!.text!.body).toBe('سنتصل بك');
    const count = sent.length;
    await http().post(`/api/admin/support/${tickets[0].id}/messages`).set('Authorization', admin).send({ kind: 'text', text: 'ملاحظة', internal: true });
    expect(sent).toHaveLength(count);
  });

  it('after "إيقاف" the number gets texts only, until "تشغيل"', async () => {
    const phone = '0925570011';
    await says(phone, { type: 'text', text: { body: 'إيقاف' } });
    const count = sent.length;
    await order(phone);
    await remind();
    expect(sent).toHaveLength(count);
    expect(await texts(phone)).toBe(1);
    await says(phone, { type: 'text', text: { body: 'تشغيل' } });
    await order(phone);
    await remind();
    expect(sent.at(-1)!.type).toBe('template');
    expect(await texts(phone)).toBe(1);
  });

  it('a switched-off type goes by text; the report counts the month and shows Meta’s cost', async () => {
    const phone = '0925570012';
    const settings = { types: { ...DEFAULT_WHATSAPP_SETTINGS.types, location: false } };
    await http().put('/api/admin/whatsapp/settings').set('Authorization', admin).send(settings).expect(200);
    await order(phone);
    await remind();
    expect(await texts(phone)).toBe(1);
    const month = new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 7);
    const r = (await http().get(`/api/admin/reports/whatsapp?month=${month}`).set('Authorization', admin).expect(200)).body;
    expect(r.cost).toEqual({ amount: 0.15, currency: 'USD', messages: 12 });
    const loc = r.types.find((t: { type: string }) => t.type === 'location');
    expect(loc.delivered).toBe(1);
    expect(loc.texts).toBe(3);
  });

  it('on the way, try at the door, delivered and payout sent: the right values, and no new text messages', async () => {
    await http().put('/api/admin/whatsapp/settings').set('Authorization', admin).send(DEFAULT_WHATSAPP_SETTINGS).expect(200);
    const phone = '0925570013';
    const id = await order(phone);
    const token = (await row(id)).track_token as string;
    const parts = () => Object.fromEntries(sent.at(-1)!.template!.components.map((c) => [c.type, c.parameters.map((x) => x.text ?? (x as { image?: { link: string } }).image?.link)]));
    await tracking.sendTrackingSms(id);
    expect(sent.at(-1)!.template!.name).toBe('wasly_on_the_way_v1');
    expect(parts().button).toEqual([token]);
    await tracking.sendTrackingSms(id);
    const once = sent.length;
    await tracking.sendTryStarted({ id, sellerId: (await row(id)).seller_id, recipientPhone: `+218${phone.slice(1)}`, tryMinutes: 10 });
    expect(sent).toHaveLength(once + 1);
    expect(parts().body).toEqual(['10']);
    // Not delivered yet: no card.
    await tracking.sendDelivered(id);
    expect(sent).toHaveLength(once + 1);
    await pool.query(`update orders set status = 'delivered', delivered_at = now() where id = $1`, [id]);
    await tracking.sendDelivered(id);
    expect(parts().header).toEqual([`http://localhost:3001/t/${token}/card`]);
    const seller = (await row(id)).seller_id as string;
    const [w] = (await pool.query(`insert into withdrawals (seller_id, amount, status, sent_at) values ($1, 1250000, 'sent', now()) returning id`, [seller])).rows;
    await (app.get(PayoutBatchesService) as unknown as { tellShops(l: object[]): Promise<void> }).tellShops([{ id: w.id, sellerId: seller, amount: 1_250_000 }]);
    expect(sent.at(-1)!.to).toBe('218921800001');
    expect(parts().body).toEqual(['1250']);
    expect(await kv.get(`sellerdoc:${parts().button[0]}`)).toContain(w.id);
    await whatsapp.fallbacks(new Date(Date.now() + 5 * 60_000));
    // Delivered already: even the tracking text has nothing left to say.
    expect(await texts(phone)).toBe(0);
  });

  it('old numbers are erased from the table', async () => {
    await pool.query(`update whatsapp_messages set created_at = now() - interval '400 days' where phone = '+218925570002'`);
    await whatsapp.eraseOlderThan(365);
    expect((await pool.query(`select count(*)::int n from whatsapp_messages where phone = '+218925570002'`)).rows[0].n).toBe(0);
  });
});
