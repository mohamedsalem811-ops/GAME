import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { DEFAULT_PRICE_RULE, lyd } from '@wasly/shared';
import { AppModule } from '../src/app.module';
import { DispatchService } from '../src/dispatch/dispatch.service';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DEV_SMS_LOG_KEY } from '../src/sms/sms-sender';
import { TRIPOLI_SITES } from '../src/pricing/tripoli-draft';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { PhotosService } from '../src/photos/photos.service';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;

const site = (nameEn: string) => {
  const s = TRIPOLI_SITES.find((x) => x.nameEn === nameEn)!;
  return { lat: s.lat, lng: s.lng };
};

describeDb('orders and prices (e2e)', () => {
  let app: INestApplication;
  const kv = new MemoryKvStore();
  const http = () => request(app.getHttpServer());
  let admin: string;
  let seller: string;
  let otherSeller: string;
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));

  async function login(phone: string, appName: string): Promise<string> {
    const e164 = `+218${phone.slice(1)}`;
    await kv.del(`otp:cooldown:${e164}`);
    await http().post('/api/auth/otp/request').send({ phone, app: appName }).expect(200);
    const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
    const code = entries.reverse().find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
    const res = await http().post('/api/auth/otp/verify').send({ phone, app: appName, code }).expect(200);
    // Sellers accept the terms before ordering; every test seller has.
    if (appName === 'seller' && res.status === 200) await http().post('/api/me/terms').set('Authorization', `Bearer ${res.body.accessToken}`).send({ version: 1 }).expect(200);
    return `Bearer ${res.body.accessToken}`;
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
      PUBLIC_API_URL: 'https://api.example.test',
    });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config, kv)] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    admin = await login('0910000000', 'admin');
    seller = await login('0921111111', 'seller');
    otherSeller = await login('0921111112', 'seller');
  });

  afterAll(async () => {
    await app?.close();
    rmSync(filesDir, { recursive: true, force: true });
  });

  it('loads the Tripoli draft once, for the super admin only', async () => {
    await http().post('/api/admin/zones/load-draft').set('Authorization', seller).expect(403);
    const res = await http().post('/api/admin/zones/load-draft').set('Authorization', admin).expect(201);
    expect(res.body.zones).toBe(TRIPOLI_SITES.length);
    const again = await http().post('/api/admin/zones/load-draft').set('Authorization', admin).expect(409);
    expect(again.body.error).toBe('zones_exist');
    // While no order uses a zone, the super admin may swap in a fresh draft.
    const replaced = await http().post('/api/admin/zones/load-draft').set('Authorization', admin).send({ replace: true }).expect(201);
    expect(replaced.body.zones).toBe(TRIPOLI_SITES.length);
    const zones = await http().get('/api/admin/zones').set('Authorization', admin).expect(200);
    // Every neighbourhood centre falls inside its own draft zone.
    const sim = await http()
      .post('/api/admin/simulate')
      .set('Authorization', admin)
      .send({ pickup: site('Dahra'), drop: site('Janzour') })
      .expect(200);
    expect(sim.body.pickupZone.nameEn).toBe('Dahra');
    expect(sim.body.dropZone.nameEn).toBe('Janzour');
    expect(sim.body.vehicles.find((v: { vehicle: string }) => v.vehicle === 'motorbike').available).toBe(true);
    expect(zones.body).toHaveLength(TRIPOLI_SITES.length);
  });

  it('changes many prices at once, by a percent or from the rule', async () => {
    const zones = (await http().get('/api/admin/zones').set('Authorization', admin)).body as { id: string; nameEn: string }[];
    const id = (n: string) => zones.find((z) => z.nameEn === n)!.id;
    const motorbike = async (from: string, to: string) => {
      const sim = await http().post('/api/admin/simulate').set('Authorization', admin).send({ pickup: site(from), drop: site(to) }).expect(200);
      return sim.body.vehicles.find((v: { vehicle: string }) => v.vehicle === 'motorbike').quote?.basePrice ?? null;
    };
    const rule = (await http().get('/api/admin/prices/rule').set('Authorization', admin).expect(200)).body;
    expect(rule).toEqual(DEFAULT_PRICE_RULE);
    // The draft was drawn with the same rule, so applying it changes nothing.
    const same = await http().post('/api/admin/prices/change').set('Authorization', admin).send({ kind: 'rule', rule, mode: 'all' }).expect(200);
    expect(same.body.changed).toBe(0);

    await http().post('/api/admin/prices/change').set('Authorization', seller).send({ kind: 'percent', percent: 10, vehicles: ['motorbike'] }).expect(403);
    const up = await http().post('/api/admin/prices/change').set('Authorization', admin).send({ kind: 'percent', percent: 10, vehicles: ['motorbike'] }).expect(200);
    expect(up.body.changed).toBe(zones.length * zones.length);
    expect(await motorbike('Dahra', 'Dahra')).toBe(lyd(16.5));

    // A new rule refills the table and is remembered for the form.
    const cheaper = { ...rule, basePrice: lyd(12) };
    await http().post('/api/admin/prices/change').set('Authorization', admin).send({ kind: 'rule', rule: { ...rule, maxPrice: lyd(5) }, mode: 'all' }).expect(400);
    await http().post('/api/admin/prices/change').set('Authorization', admin).send({ kind: 'rule', rule: cheaper, mode: 'all' }).expect(200);
    expect(await motorbike('Dahra', 'Dahra')).toBe(lyd(12));
    expect((await http().get('/api/admin/prices/rule').set('Authorization', admin)).body.basePrice).toBe(lyd(12));

    // Filling only empty cells leaves the rest alone.
    await http()
      .put('/api/admin/prices')
      .set('Authorization', admin)
      .send({ entries: [{ fromZoneId: id('Dahra'), toZoneId: id('Janzour'), vehicle: 'motorbike', price: null }] })
      .expect(200);
    expect(await motorbike('Dahra', 'Janzour')).toBeNull();
    const fill = await http().post('/api/admin/prices/change').set('Authorization', admin).send({ kind: 'rule', rule, mode: 'missing' }).expect(200);
    expect(fill.body.changed).toBe(2);
    expect(await motorbike('Dahra', 'Dahra')).toBe(lyd(12));

    // Back to the draft for the tests that follow.
    await http().post('/api/admin/prices/change').set('Authorization', admin).send({ kind: 'rule', rule, mode: 'all' }).expect(200);
    expect(await motorbike('Dahra', 'Dahra')).toBe(lyd(15));
  });

  it('sets prices both ways and changes fees through settings', async () => {
    const zones = (await http().get('/api/admin/zones').set('Authorization', admin)).body as { id: string; nameEn: string }[];
    const id = (n: string) => zones.find((z) => z.nameEn === n)!.id;
    await http()
      .put('/api/admin/prices')
      .set('Authorization', admin)
      .send({ entries: [{ fromZoneId: id('Dahra'), toZoneId: id('Ben Ashour'), vehicle: 'motorbike', price: lyd(10) }] })
      .expect(200);
    const settings = (await http().get('/api/admin/settings/pricing').set('Authorization', admin).expect(200)).body;
    expect(settings.codFee).toBe(lyd(1));
    await http().put('/api/admin/settings/pricing').set('Authorization', admin).send({ ...settings, codFee: lyd(1) }).expect(200);
    const sim = await http()
      .post('/api/admin/simulate')
      .set('Authorization', admin)
      .send({ pickup: site('Ben Ashour'), drop: site('Dahra'), goodsAmount: lyd(100) })
      .expect(200);
    const q = sim.body.vehicles.find((v: { vehicle: string }) => v.vehicle === 'motorbike').quote;
    // The plan's example: goods 100, delivery 10, COD fee 1.
    expect([q.driverCollects, q.driverShare, q.driverHandsOver, q.platformKeeps, q.sellerReceives]).toEqual(
      [110, 8, 102, 3, 99].map(lyd),
    );
  });

  it('keeps a seller profile and pickup addresses, refusing places outside the zones', async () => {
    await http().patch('/api/seller/profile').set('Authorization', seller).send({ name: 'Huda', shopName: 'Huda Perfumes', sellerType: 'social' }).expect(200);
    const profile = await http().get('/api/seller/profile').set('Authorization', seller).expect(200);
    expect(profile.body).toMatchObject({ shopName: 'Huda Perfumes', complete: true });
    const out = await http().post('/api/seller/addresses').set('Authorization', seller).send({ label: 'Desert', lat: 30, lng: 15 }).expect(422);
    expect(out.body.error).toBe('outside_service_area');
    await http().post('/api/seller/addresses').set('Authorization', seller).send({ label: 'Shop', ...site('Dahra') }).expect(201);
    const list = await http().get('/api/seller/addresses').set('Authorization', seller).expect(200);
    expect(list.body[0]).toMatchObject({ label: 'Shop', isDefault: true, zone: { nameEn: 'Dahra' } });
  });

  it('quotes, creates and lists an order; other sellers cannot see it', async () => {
    const [address] = (await http().get('/api/seller/addresses').set('Authorization', seller)).body;
    const base = {
      pickup: { addressId: address.id },
      drop: { point: site('Ben Ashour'), landmark: 'near the mosque' },
      parcel: { size: 'shoebox', pieces: 2 },
      paymentMethod: 'cash',
      feePayer: 'recipient',
      goodsAmount: lyd(100),
    };
    const quote = await http().post('/api/seller/quote').set('Authorization', seller).send(base).expect(200);
    expect(quote.body.suggested).toBe('motorbike');
    expect(quote.body.vehicles[0]).toMatchObject({ vehicle: 'motorbike', available: true, quote: { delivery: lyd(10), recipientPays: lyd(110) } });

    const tooSmall = await http()
      .post('/api/seller/orders')
      .set('Authorization', seller)
      .send({ ...base, parcel: { size: 'fridge' }, vehicle: 'motorbike', recipient: { name: 'Sara', phone: '0925551234' } })
      .expect(422);
    expect(tooSmall.body.error).toBe('vehicle_too_small');

    const created = await http()
      .post('/api/seller/orders')
      .set('Authorization', seller)
      .send({ ...base, vehicle: 'motorbike', recipient: { name: 'Sara', phone: '0925551234' } })
      .expect(201);
    expect(created.body).toMatchObject({ code: 'WS-1001', status: 'pending', recipient: { phone: '+218925551234' } });
    expect(created.body.drop.zone.nameEn).toBe('Ben Ashour');

    const list = await http().get('/api/seller/orders').set('Authorization', seller).expect(200);
    expect(list.body.orders).toHaveLength(1);
    await http().get(`/api/seller/orders/${created.body.id}`).set('Authorization', otherSeller).expect(404);
    const adminList = await http().get('/api/admin/orders?q=WS-1001').set('Authorization', admin).expect(200);
    expect(adminList.body.orders[0].seller.shopName).toBe('Huda Perfumes');
  });

  it('takes parcel photos: shrunk, location removed, attached to the order, behind signed links', async () => {
    // A big photo from a phone, with its GPS location written in.
    const phonePhoto = await sharp({ create: { width: 4000, height: 3000, channels: 3, background: '#c08040' } })
      .withExif({ IFD0: { Make: 'Phone' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '32/1 53/1 0/1', GPSLongitudeRef: 'E', GPSLongitude: '13/1 11/1 0/1' } })
      .jpeg()
      .toBuffer();
    expect((await sharp(phonePhoto).metadata()).exif).toBeTruthy();

    const upload = (auth: string, kind = 'parcel', data = phonePhoto) =>
      http().post('/api/photos').set('Authorization', auth).field('kind', kind).attach('photo', data, { filename: 'p.jpg', contentType: 'image/jpeg' });

    const up = await upload(seller).expect(201);
    expect(up.body).toMatchObject({ kind: 'parcel', width: 1600, height: 1200 });
    expect(up.body.url).toMatch(/^https:\/\/api\.example\.test\/api\/photos\/[0-9a-f-]+\/file\?e=\d+&s=/);
    const path = up.body.url.replace('https://api.example.test', '');
    const served = await http().get(path).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on('data', (c: Buffer) => chunks.push(c));
      res.on('end', () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(served.headers['content-type']).toBe('image/jpeg');
    const meta = await sharp(served.body as Buffer).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.width).toBe(1600);

    // Tampered links and other people's photos get nothing.
    await http().get(path.replace(/s=[^&]+/, 's=AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA')).expect(404);
    await upload(seller, 'delivery').expect(403);
    const notImage = await upload(seller, 'parcel', Buffer.from('not a photo')).expect(422);
    expect(notImage.body.error).toBe('invalid_photo');
    const theirs = await upload(otherSeller).expect(201);

    const [address] = (await http().get('/api/seller/addresses').set('Authorization', seller)).body;
    const order = {
      pickup: { addressId: address.id },
      drop: { point: site('Ben Ashour') },
      parcel: { size: 'shoebox' },
      paymentMethod: 'prepaid',
      feePayer: 'seller',
      vehicle: 'motorbike',
      recipient: { name: 'Mona', phone: '0925550000' },
    };
    const stolen = await http().post('/api/seller/orders').set('Authorization', seller).send({ ...order, photoIds: [theirs.body.id] }).expect(422);
    expect(stolen.body.error).toBe('invalid_photo');
    await http().post('/api/seller/orders').set('Authorization', seller).send({ ...order, photoIds: Array(4).fill(up.body.id) }).expect(400);

    const created = await http().post('/api/seller/orders').set('Authorization', seller).send({ ...order, photoIds: [up.body.id] }).expect(201);
    expect(created.body.photos).toEqual([expect.objectContaining({ id: up.body.id, kind: 'parcel' })]);
    // A photo goes on one order only.
    await http().post('/api/seller/orders').set('Authorization', seller).send({ ...order, photoIds: [up.body.id] }).expect(422);
    const detail = await http().get(`/api/admin/orders/${created.body.id}`).set('Authorization', admin).expect(200);
    expect((detail.body.order ?? detail.body).photos).toHaveLength(1);

    // The other seller's photo was never attached: after a day it is swept away, file and all.
    const pool = new Pool({ connectionString: DATABASE_URL });
    await pool.query("update photos set created_at = now() - interval '25 hours' where id = $1", [theirs.body.id]);
    await pool.end();
    const swept = await app.get(PhotosService).sweep();
    expect(swept).toBe(1);
    const files = readdirSync(filesDir, { recursive: true }).filter((f) => String(f).endsWith('.jpg'));
    expect(files).toHaveLength(1);
  });

  it('refuses cash above the limit', async () => {
    const res = await http()
      .post('/api/seller/quote')
      .set('Authorization', seller)
      .send({ pickup: { point: site('Dahra') }, drop: { point: site('Dahra') }, parcel: { size: 'envelope' }, paymentMethod: 'cash', feePayer: 'seller', goodsAmount: lyd(5000) })
      .expect(422);
    expect(res.body.error).toBe('cod_too_high');
  });

  it('waits for the recipient pin, then prices the order from it', async () => {
    const created = await http()
      .post('/api/seller/orders')
      .set('Authorization', seller)
      .send({
        pickup: { point: site('Dahra') },
        drop: { askRecipient: true, area: 'Janzour' },
        parcel: { size: 'envelope' },
        paymentMethod: 'transfer',
        feePayer: 'recipient',
        goodsAmount: lyd(45),
        vehicle: 'motorbike',
        recipient: { name: 'Mona', phone: '0913334455' },
      })
      .expect(201);
    expect(created.body.status).toBe('awaiting_location');
    expect(created.body.quote).toBeNull();
    const token = created.body.locationToken;
    const page = await http().get(`/api/public/locate/${token}`).expect(200);
    expect(page.body).toMatchObject({ shopName: 'Huda Perfumes', recipientName: 'Mona', toPay: null });
    await http().post(`/api/public/locate/${token}`).send({ lat: 30, lng: 15 }).expect(422);
    const pinned = await http().post(`/api/public/locate/${token}`).send({ ...site('Janzour'), details: 'Building 4' }).expect(200);
    expect(pinned.body.zone.nameEn).toBe('Janzour');
    const order = await http().get(`/api/seller/orders/${created.body.id}`).set('Authorization', seller).expect(200);
    expect(order.body.status).toBe('pending');
    expect(order.body.quote.recipientPays).toBe(lyd(45) + order.body.quote.delivery);
    expect(order.body.quote.codFee).toBe(0);
  });

  it('lists past customers, newest first, with the pin they sent; search by name or number', async () => {
    const list = (await http().get('/api/seller/customers').set('Authorization', seller).expect(200)).body;
    expect(list[0]).toMatchObject({ name: 'Mona', phone: '+218913334455', orders: 1, area: 'Janzour' });
    expect(list[0].point.lat).toBeCloseTo(site('Janzour').lat);
    expect(list.find((c: { name: string }) => c.name === 'Sara')).toBeTruthy();
    expect((await http().get('/api/seller/customers?q=mon').set('Authorization', seller)).body.map((c: { phone: string }) => c.phone)).toEqual(['+218913334455', '+218925550000']);
    expect((await http().get('/api/seller/customers?q=0913').set('Authorization', seller)).body.map((c: { phone: string }) => c.phone)).toEqual(['+218913334455']);
    expect((await http().get('/api/seller/customers').set('Authorization', otherSeller).expect(200)).body).toEqual([]);
    const pool = new Pool({ connectionString: DATABASE_URL });
    // An area since switched off is left for the seller to choose again.
    const zoneId = list[0].zoneId;
    expect(zoneId).toBeTruthy();
    await pool.query(`update zones set active = false where id = $1`, [zoneId]);
    expect((await http().get('/api/seller/customers').set('Authorization', seller)).body[0].zoneId).toBeNull();
    await pool.query(`update zones set active = true where id = $1`, [zoneId]);
    // Recipients erased by the privacy timer are nobody's customers any more.
    await pool.query(`update orders set recipient_phone = 'erased', recipient_name = '—' where recipient_phone = '+218913334455'`);
    const afterErase = (await http().get('/api/seller/customers').set('Authorization', seller)).body;
    expect(afterErase.some((c: { phone: string }) => c.phone === 'erased' || c.phone === '+218913334455')).toBe(false);
    await pool.query(`update orders set recipient_phone = '+218913334455', recipient_name = 'Mona' where recipient_phone = 'erased'`);
    await pool.end();
    // Location links: only Google's map hosts are opened; a link with the pin in it needs no network.
    await http().post('/api/seller/map-link').set('Authorization', seller).send({ url: 'https://evil.example/x' }).expect(400);
    const direct = await http().post('/api/seller/map-link').set('Authorization', seller).send({ url: 'https://www.google.com/maps/@32.8872,13.1913,15z' }).expect(200);
    expect(direct.body.point).toEqual({ lat: 32.8872, lng: 13.1913 });
  });

  it('cancels free before a driver accepts, and not twice', async () => {
    const { orders } = (await http().get('/api/seller/orders').set('Authorization', seller)).body;
    const res = await http().post(`/api/seller/orders/${orders[0].id}/cancel`).set('Authorization', seller).send({ reason: 'customer changed mind' }).expect(200);
    expect(res.body).toMatchObject({ status: 'cancelled', cancellationFee: 0 });
    const again = await http().post(`/api/seller/orders/${orders[0].id}/cancel`).set('Authorization', seller).send({}).expect(409);
    expect(again.body.error).toBe('cannot_cancel');
    await http().get(`/api/public/locate/${orders[0].locationToken ?? 'xxxxxxxxxxxx'}`).expect(404);
  });

  it('holds an area-only order until the customer confirms they are ready (a super admin switch)', async () => {
    const zones = (await http().get('/api/seller/zones').set('Authorization', seller).expect(200)).body as { id: string; nameEn: string }[];
    const zoneId = zones.find((z) => z.nameEn === 'Janzour')!.id;
    const create = () =>
      http()
        .post('/api/seller/orders')
        .set('Authorization', seller)
        .send({
          pickup: { point: site('Dahra') },
          drop: { zoneId, landmark: 'Near the bakery' },
          parcel: { size: 'envelope' },
          paymentMethod: 'cash',
          feePayer: 'recipient',
          goodsAmount: lyd(20),
          vehicle: 'motorbike',
          recipient: { name: 'Salma', phone: '0913330000' },
        })
        .expect(201);
    const held = (await create()).body;
    expect(held.status).toBe('awaiting_location');
    expect(held.quote).not.toBeNull(); // the area gives the price
    const token = held.locationToken;
    expect((await http().get(`/api/public/locate/${token}`).expect(200)).body).toMatchObject({ canConfirm: true, landmark: 'Near the bakery' });
    const ok = await http().post(`/api/public/locate/${token}/confirm`).send({ details: 'Third floor' }).expect(200);
    expect(ok.body.toPay).toBe(held.quote.recipientPays);
    const order = (await http().get(`/api/seller/orders/${held.id}`).set('Authorization', seller).expect(200)).body;
    expect(order.status).toBe('pending');
    expect(order.events.find((e: { type: string }) => e.type === 'located').data).toEqual({ confirmed: true });
    await http().post(`/api/public/locate/${token}/confirm`).send({}).expect(409);
    expect((await http().get(`/api/public/locate/${token}`).expect(200)).body.canConfirm).toBe(false);

    // Switched off: the order goes straight to a driver, as before.
    const settings = (await http().get('/api/admin/settings/dispatch').set('Authorization', admin).expect(200)).body;
    await http().put('/api/admin/settings/dispatch').set('Authorization', admin).send({ ...settings, confirmAreaOrders: false }).expect(200);
    expect((await create()).body.status).toBe('pending');
    await http().put('/api/admin/settings/dispatch').set('Authorization', admin).send({ ...settings, confirmAreaOrders: true }).expect(200);

    // A customer who never confirms still gets the parcel: after the confirm wait it goes to drivers, not cancelled.
    const waiting = (await create()).body;
    expect(waiting.status).toBe('awaiting_location');
    await app.get(DispatchService).tick(new Date(Date.now() + (settings.confirmWaitMinutes + 1) * 60_000));
    const sent = (await http().get(`/api/seller/orders/${waiting.id}`).set('Authorization', seller).expect(200)).body;
    expect(sent.status).not.toBe('awaiting_location');
    expect(sent.status).not.toBe('cancelled');
    expect(sent.events.find((e: { type: string }) => e.type === 'located').data).toMatchObject({ unconfirmed: true });
    const pool = new Pool({ connectionString: DATABASE_URL });
    await pool.query(`update orders set status = 'cancelled' where recipient_name = 'Salma'`);
    await pool.end();
  });

  it('applies a seller deal to the delivery price', async () => {
    const me = (await http().get('/api/me').set('Authorization', seller)).body;
    await http().put(`/api/admin/sellers/${me.id}/deal`).set('Authorization', admin).send({ deal: { kind: 'percent', value: 50 } }).expect(200);
    const quote = await http()
      .post('/api/seller/quote')
      .set('Authorization', seller)
      .send({ pickup: { point: site('Dahra') }, drop: { point: site('Ben Ashour') }, parcel: { size: 'envelope' }, paymentMethod: 'prepaid', feePayer: 'seller' })
      .expect(200);
    expect(quote.body.vehicles[0].quote).toMatchObject({ basePrice: lyd(10), discount: lyd(5), delivery: lyd(5), sellerReceives: -lyd(5) });
  });

  it('refuses to replace the draft once orders use its zones', async () => {
    const res = await http().post('/api/admin/zones/load-draft').set('Authorization', admin).send({ replace: true }).expect(409);
    expect(res.body.error).toBe('zones_in_use');
  });
});
