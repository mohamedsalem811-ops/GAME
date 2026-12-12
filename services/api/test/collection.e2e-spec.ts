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
import { CollectionService } from '../src/collection/collection.service';
import { signCurrentContract } from './contract-helper';

const DATABASE_URL = process.env.TEST_DATABASE_URL;
const describeDb = DATABASE_URL ? describe : describe.skip;
const DAY = 86_400_000;

describeDb('collecting unpaid driver cash: three notices, a plan, then the lawyer (e2e)', () => {
  let app: INestApplication;
  let pool: Pool;
  let svc: CollectionService;
  const kv = new MemoryKvStore();
  const filesDir = mkdtempSync(join(tmpdir(), 'wasly-files-'));
  const http = () => request(app.getHttpServer());
  type Who = { auth: string; id: string };
  let admin: Who;
  let finance: Who;

  async function login(phone: string, appName: string): Promise<Who> {
    const e164 = `+218${phone.slice(1)}`;
    await kv.del(`otp:cooldown:${e164}`);
    await http().post('/api/auth/otp/request').send({ phone, app: appName }).expect(200);
    const entries = (await kv.list(DEV_SMS_LOG_KEY)).map((e) => JSON.parse(e));
    const code = entries.find((e: { phone: string }) => e.phone === e164).message.match(/(\d{6})/)[1];
    const res = await http().post('/api/auth/otp/verify').send({ phone, app: appName, code }).expect(200);
    return { auth: `Bearer ${res.body.accessToken}`, id: res.body.user.id as string };
  }

  async function driver(phone: string, name: string): Promise<Who> {
    const d = await login(phone, 'driver');
    await pool.query(`update users set status = 'active', name = $2 where id = $1`, [d.id, name]);
    await signCurrentContract(pool, d.id);
    return d;
  }

  /** What the driver holds, and since when: the ledger's running balance, set directly for the test. */
  const owe = (id: string, amount: number, since: Date | null) =>
    pool.query(`update driver_profiles set cash_owed = $2, cash_owed_since = $3 where user_id = $1`, [id, amount, since]);
  const smsTo = async (phone: string) =>
    (await kv.list(DEV_SMS_LOG_KEY)).reverse().map((e) => JSON.parse(e) as { phone: string; message: string }).filter((e) => e.phone === `+218${phone.slice(1)}` && !/\d{6}/.test(e.message));
  const work = async (who: Who) => (await http().get('/api/driver/work').set('Authorization', who.auth).expect(200)).body;
  const cases = async (status?: string) => (await http().get(`/api/admin/collection${status ? `?status=${status}` : ''}`).set('Authorization', admin.auth).expect(200)).body as { id: string; driverId: string; status: string; noticesSent: number; owedNow: number; amountAtOpen: number }[];

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });
    await pool.query('drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;');
    const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL, REDIS_URL: 'redis://unused:6379', JWT_ACCESS_SECRET: 'a'.repeat(32), SUPER_ADMIN_PHONE: '0910000000', FILES_DIR: filesDir });
    const moduleRef = await Test.createTestingModule({ imports: [AppModule.forRoot(config, kv)] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api');
    await app.init();
    svc = app.get(CollectionService);
    admin = await login('0910000000', 'admin');
    await pool.query(`insert into users (phone, name, role) values ('+218910000055', 'Finance', 'finance')`);
    finance = await login('0910000055', 'admin');
  });

  afterAll(async () => {
    await app?.close();
    await pool?.end();
    rmSync(filesDir, { recursive: true, force: true });
  });

  it('sends three notices a few days apart, keeps going after a part payment, then suspends and waits for the lawyer', async () => {
    const d = await driver('0941000001', 'Late Driver');
    const t0 = new Date();
    // Still inside the hand-in time: nothing happens.
    await owe(d.id, lyd(50), new Date(t0.getTime() - 3600_000));
    await svc.run(t0);
    expect(await cases()).toHaveLength(0);

    // Past it: case opens with notice 1, by SMS and in the app.
    await owe(d.id, lyd(50), new Date(t0.getTime() - 100 * 3600_000));
    await svc.run(t0);
    let [c] = await cases();
    expect(c).toMatchObject({ driverId: d.id, status: 'notices', noticesSent: 1, amountAtOpen: lyd(50) });
    let sms = await smsTo('0941000001');
    expect(sms).toHaveLength(1);
    expect(sms[0].message).toContain('تنبيه أول');
    expect(sms[0].message).toContain('50');
    const w1 = await work(d);
    expect(w1.collection.status).toBe('notices');
    expect(w1.collection.notices).toHaveLength(1);
    expect(w1.collection.notices[0]).toMatchObject({ number: 1, amount: lyd(50), smsSent: true });
    expect(w1.collection.notices[0].sentAt).toBe(t0.toISOString());

    // Running again the same day sends nothing new.
    await svc.run(new Date(t0.getTime() + DAY));
    expect((await cases())[0].noticesSent).toBe(1);

    // A part payment doesn't stop the notices.
    await owe(d.id, lyd(20), new Date(t0.getTime() - 100 * 3600_000));
    const t2 = new Date(t0.getTime() + 3 * DAY + 60_000);
    await svc.run(t2);
    [c] = await cases();
    expect(c).toMatchObject({ noticesSent: 2, owedNow: lyd(20) });
    sms = await smsTo('0941000001');
    expect(sms[1].message).toContain('تنبيه ثانٍ');
    expect(sms[1].message).toContain('20');

    // The final notice gives three more days, with the date in the message.
    const t3 = new Date(t2.getTime() + 3 * DAY + 60_000);
    await svc.run(t3);
    const w3 = await work(d);
    expect(w3.collection.notices).toHaveLength(3);
    expect(w3.collection.notices[2].deadline).toBe(new Date(t3.getTime() + 3 * DAY).toISOString());
    expect((await smsTo('0941000001'))[2].message).toContain('تنبيه أخير');

    // Not yet ready before the deadline.
    await svc.run(new Date(t3.getTime() + 2 * DAY));
    expect((await cases())[0].status).toBe('notices');
    // The lawyer only comes after the final notice runs out.
    await http().post(`/api/admin/collection/${c.id}/lawyer`).set('Authorization', admin.auth).send({ note: 'Too early' }).expect(409);

    await svc.run(new Date(t3.getTime() + 3 * DAY + 60_000));
    expect((await cases())[0].status).toBe('ready');
    const u = await pool.query(`select u.status, p.suspended_reason from users u join driver_profiles p on p.user_id = u.id where u.id = $1`, [d.id]);
    expect(u.rows[0].status).toBe('suspended');
    expect(u.rows[0].suspended_reason).toContain('البند 6');

    // Only the super admin sends a case to the lawyer.
    await http().post(`/api/admin/collection/${c.id}/lawyer`).set('Authorization', finance.auth).send({ note: 'Sent' }).expect(403);
    await http().post(`/api/admin/collection/${c.id}/lawyer`).set('Authorization', admin.auth).send({ note: 'Given to the lawyer with the statement' }).expect(200);
    expect((await cases('lawyer'))[0].id).toBe(c.id);

    // Paying everything closes the case, even at the lawyer's.
    await owe(d.id, 0, null);
    await svc.run(new Date(t3.getTime() + 10 * DAY));
    expect((await cases())[0].status).toBe('settled');
    const audit = await pool.query(`select action from audit_log where target_id = $1 and action like 'collection.%' order by created_at`, [d.id]);
    expect(audit.rows.map((r) => r.action)).toEqual(['collection.notice', 'collection.notice', 'collection.notice', 'collection.ready', 'collection.lawyer', 'collection.settled']);
  });

  it('stops the notices on a payment plan, starts again when the plan is not kept, and closes on full payment', async () => {
    const d = await driver('0941000002', 'Plan Driver');
    const t0 = new Date();
    await owe(d.id, lyd(80), new Date(t0.getTime() - 100 * 3600_000));
    await svc.run(t0);
    const c = (await cases()).find((x) => x.driverId === d.id)!;

    // Finance staff record a plan; no notices while it holds.
    await http().post(`/api/admin/collection/${c.id}/plan`).set('Authorization', finance.auth).send({ note: '20 LYD every Thursday' }).expect(200);
    await svc.run(new Date(t0.getTime() + 20 * DAY));
    let now = (await cases()).find((x) => x.id === c.id)!;
    expect(now).toMatchObject({ status: 'plan', noticesSent: 1 });
    expect((await work(d)).collection.plan).toBe('20 LYD every Thursday');

    // The plan was not kept: notice 2 goes at once.
    await http().post(`/api/admin/collection/${c.id}/end-plan`).set('Authorization', finance.auth).expect(200);
    now = (await cases()).find((x) => x.id === c.id)!;
    expect(now).toMatchObject({ status: 'notices', noticesSent: 2 });

    // Full payment before the end: closed, and a later delay opens a new case.
    await owe(d.id, 0, null);
    await svc.run(new Date(t0.getTime() + 21 * DAY));
    expect((await cases()).find((x) => x.id === c.id)!.status).toBe('settled');
    await owe(d.id, lyd(10), new Date(t0.getTime() - 100 * 3600_000));
    await svc.run(new Date(t0.getTime() + 22 * DAY));
    const mine = (await cases()).filter((x) => x.driverId === d.id);
    expect(mine.map((x) => x.status).sort()).toEqual(['notices', 'settled']);
    expect((await work(d)).collection.notices).toHaveLength(1);
  });

  it('puts everything for the lawyer in one statement: driver, signed contract, account lines, receipts and notices', async () => {
    const d = await driver('0941000003', 'Statement Driver');
    await pool.query(`update driver_profiles set national_id = '119900112233', plate = '5-12345' where user_id = $1`, [d.id]);
    const since = new Date(Date.now() - 100 * 3600_000);
    const tx = () => pool.query(`select gen_random_uuid() as id`).then((r) => r.rows[0].id as string);
    // Cash taken twice, and 30 LYD paid in at the office with a receipt.
    await pool.query(`insert into ledger_entries (tx_id, kind, account, party_id, amount, created_at) values ($1, 'adjustment', 'driver', $2, $3, $4)`, [await tx(), d.id, lyd(60), new Date(since.getTime() + 1000)]);
    await pool.query(`insert into ledger_entries (tx_id, kind, account, party_id, amount, created_at) values ($1, 'adjustment', 'driver', $2, $3, $4)`, [await tx(), d.id, lyd(40), new Date(since.getTime() + 2000)]);
    await pool.query(`insert into ledger_entries (tx_id, kind, account, party_id, amount, ref, created_at) values ($1, 'settlement', 'driver', $2, $3, 'R-1001', $4)`, [await tx(), d.id, -lyd(30), new Date(since.getTime() + 3000)]);
    await owe(d.id, lyd(70), since);
    await svc.run(new Date());
    const c = (await cases()).find((x) => x.driverId === d.id)!;

    const st = (await http().get(`/api/admin/collection/${c.id}`).set('Authorization', finance.auth).expect(200)).body;
    expect(st.driver).toMatchObject({ name: 'Statement Driver', phone: '+218941000003', nationalId: '119900112233', plate: '5-12345' });
    expect(st.contract.version).toBe(1);
    expect(st.contract.signatureUrl).toBeTruthy();
    expect(st.lines.map((l: { amount: number }) => l.amount)).toEqual([lyd(60), lyd(40), -lyd(30)]);
    expect(st.lines[2].ref).toBe('R-1001');
    expect(st.totals).toEqual({ taken: lyd(100), paid: lyd(30), owed: lyd(70) });
    expect(st.notices).toHaveLength(1);
    expect(st.notices[0].text).toContain('تنبيه أول');
    expect(st.case.owedSince).toBe(since.toISOString());
    // Sellers and drivers can't read it.
    await http().get(`/api/admin/collection/${c.id}`).set('Authorization', d.auth).expect(403);
  });

  it('lets only the super admin change the days between notices', async () => {
    await http().put('/api/admin/collection/settings').set('Authorization', finance.auth).send({ gapDays: 5, finalDays: 7 }).expect(403);
    await http().put('/api/admin/collection/settings').set('Authorization', admin.auth).send({ gapDays: 0, finalDays: 7 }).expect(400);
    await http().put('/api/admin/collection/settings').set('Authorization', admin.auth).send({ gapDays: 5, finalDays: 7 }).expect(200);
    expect((await http().get('/api/admin/collection/settings').set('Authorization', finance.auth).expect(200)).body).toEqual({ gapDays: 5, finalDays: 7 });
  });
});
