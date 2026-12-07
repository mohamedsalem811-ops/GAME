import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { Pool } from 'pg';
import { DEFAULT_PRICE_RULE, lyd } from '@wasly/shared';
import { AppModule } from '../src/app.module';
import { loadConfig } from '../src/config';
import { MemoryKvStore } from '../src/common/kv-store';
import { DEV_SMS_LOG_KEY } from '../src/sms/sms-sender';
import { TRIPOLI_SITES } from '../src/pricing/tripoli-draft';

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

  async function login(phone: string, appName: string): Promise<string> {
    const e164 = `+218${phone.slice(1)}`;
    await kv.del(`otp:cooldown:${e164}`);
    await http().post('/api/auth/otp/request').send({ phone, app: appName }).expect(200);
    const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
    const code = entries.reverse().find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
    const res = await http().post('/api/auth/otp/verify').send({ phone, app: appName, code }).expect(200);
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

  it('cancels free before a driver accepts, and not twice', async () => {
    const { orders } = (await http().get('/api/seller/orders').set('Authorization', seller)).body;
    const res = await http().post(`/api/seller/orders/${orders[0].id}/cancel`).set('Authorization', seller).send({ reason: 'customer changed mind' }).expect(200);
    expect(res.body).toMatchObject({ status: 'cancelled', cancellationFee: 0 });
    const again = await http().post(`/api/seller/orders/${orders[0].id}/cancel`).set('Authorization', seller).send({}).expect(409);
    expect(again.body.error).toBe('cannot_cancel');
    await http().get(`/api/public/locate/${orders[0].locationToken ?? 'xxxxxxxxxxxx'}`).expect(404);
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
