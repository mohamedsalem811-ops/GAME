import { HttpStatus, Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { and, asc, desc, eq, inArray, ne, sql } from 'drizzle-orm';
import {
  CollectionCaseRow,
  CollectionNoticeView,
  CollectionSettings,
  collectionSettingsSchema,
  CollectionStatus,
  collectionNoticeSms,
  DEFAULT_COLLECTION_SETTINGS,
  CollectionStatement,
  DriverCollectionView,
  formatLyd,
  orderCode,
} from '@wasly/shared';
import { APP_CONFIG, AppConfig } from '../config';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, collectionCases, collectionNotices, driverProfiles, ledgerEntries, orders, users } from '../db/schema';
import { PhotosService } from '../photos/photos.service';
import { DriversService } from '../drivers/drivers.service';
import { readFinanceSettings } from '../money/finance-settings';
import { PushService } from '../push/push.service';
import { SMS_SENDER, SmsSender } from '../sms/sms-sender';

const KEY = 'collection';
const EVERY_MS = 5 * 60_000;
const DAY = 86_400_000;
type CaseRow = typeof collectionCases.$inferSelect;

const deadlineText = (d: Date) =>
  new Intl.DateTimeFormat('ar-LY-u-nu-latn', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Tripoli' }).format(d);

/**
 * The contract's clause 6, run by the system: three payment notices to a driver who keeps the cash
 * they collected past the hand-in deadline, then suspension and a case ready for legal action.
 */
@Injectable()
export class CollectionService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(CollectionService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(KV_STORE) private readonly kv: KvStore,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    private readonly push: PushService,
    private readonly drivers: DriversService,
    private readonly photos: PhotosService,
  ) {}

  onModuleInit() {
    if (this.config.NODE_ENV === 'test') return;
    this.timer = setInterval(() => this.runLocked().catch((e) => this.log.error(`collection round failed: ${e}`)), EVERY_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /* ---- Settings ---- */

  async settings(): Promise<CollectionSettings> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, KEY) });
    const parsed = collectionSettingsSchema.safeParse({ ...DEFAULT_COLLECTION_SETTINGS, ...((row?.value as object) ?? {}) });
    return parsed.success ? parsed.data : DEFAULT_COLLECTION_SETTINGS;
  }

  async updateSettings(actorId: string, value: CollectionSettings) {
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: KEY, value, updatedBy: actorId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actorId, updatedAt: new Date() } });
      await tx.insert(auditLog).values({ actorId, action: 'settings.collection', data: value });
    });
    return value;
  }

  /* ---- The round ---- */

  private async runLocked() {
    if ((await this.kv.incr('collection:lock', 60)) > 1) return;
    await this.run();
  }

  /** Opens cases for late drivers, sends notices that are due, and closes cases that are paid. */
  async run(now = new Date()) {
    const [s, money] = await Promise.all([this.settings(), readFinanceSettings(this.db)]);
    const hours = money.settlementHours * 3600_000;

    // Past the hand-in deadline, with no case open yet: open one, with notice 1 due now.
    const late = await this.db
      .select({ id: driverProfiles.userId, owed: driverProfiles.cashOwed, since: driverProfiles.cashOwedSince })
      .from(driverProfiles)
      .where(
        sql`${driverProfiles.cashOwed} > 0 and ${driverProfiles.cashOwedSince} < ${new Date(now.getTime() - hours)}
          and not exists (select 1 from collection_cases c where c.driver_id = ${driverProfiles.userId} and c.status <> 'settled')`,
      );
    for (const d of late) {
      await this.db
        .insert(collectionCases)
        .values({ driverId: d.id, openedAt: new Date(d.since!.getTime() + hours), owedSince: d.since, amountAtOpen: d.owed, nextAt: now })
        .onConflictDoNothing();
    }

    const open = await this.db
      .select({ c: collectionCases, owed: driverProfiles.cashOwed, sent: sql<number>`(select count(*)::int from collection_notices n where n.case_id = ${collectionCases.id})` })
      .from(collectionCases)
      .innerJoin(driverProfiles, eq(driverProfiles.userId, collectionCases.driverId))
      .where(ne(collectionCases.status, 'settled'));

    for (const { c, owed, sent } of open) {
      try {
        if (owed <= 0) {
          await this.settle(c, null, 'paid', now);
        } else if (c.status === 'notices' && c.nextAt && c.nextAt <= now) {
          if (sent < 3) await this.notify(c, (sent + 1) as 1 | 2 | 3, owed, s, now);
          else await this.makeReady(c, now);
        }
      } catch (e) {
        this.log.warn(`collection case ${c.number}: ${e}`);
      }
    }
  }

  private async notify(c: CaseRow, n: 1 | 2 | 3, owed: number, s: CollectionSettings, now: Date) {
    const deadline = n === 3 ? new Date(now.getTime() + s.finalDays * DAY) : null;
    const text = collectionNoticeSms(n, formatLyd(owed), deadline ? deadlineText(deadline) : null);
    // Recorded first: if two rounds race, only one notice of each number exists, and only it is sent.
    const [row] = await this.db
      .insert(collectionNotices)
      .values({ caseId: c.id, number: n, sentAt: now, amount: owed, deadline, text })
      .onConflictDoNothing()
      .returning({ id: collectionNotices.id });
    if (!row) return;
    await this.db
      .update(collectionCases)
      .set({ nextAt: deadline ?? new Date(now.getTime() + s.gapDays * DAY), updatedAt: now })
      .where(eq(collectionCases.id, c.id));
    await this.db.insert(auditLog).values({ actorId: null, action: 'collection.notice', targetId: c.driverId, data: { case: c.number, number: n, amount: owed } });

    const [driver] = await this.db.select({ phone: users.phone }).from(users).where(eq(users.id, c.driverId));
    if (driver) {
      try {
        await this.sms.send(driver.phone, text);
        await this.db.update(collectionNotices).set({ smsSent: true }).where(eq(collectionNotices.id, row.id));
      } catch (e) {
        this.log.warn(`collection notice SMS not sent: ${e}`);
      }
    }
    const amount = formatLyd(owed);
    const titles: Record<1 | 2 | 3, [string, string]> = {
      1: ['تنبيه أول بالسداد', 'First payment notice'],
      2: ['تنبيه ثانٍ بالسداد', 'Second payment notice'],
      3: ['تنبيه أخير بالسداد', 'Final payment notice'],
    };
    this.push.collectionNotice(c.driverId, n, titles[n], [
      `سلّم أمانة التحصيل ${amount} د.ل في المكتب.`,
      `Hand in the ${amount} LYD you collected at the office.`,
    ]);
  }

  /** The final notice ran out: suspend the driver; the case waits for the super admin to send it to the lawyer. */
  private async makeReady(c: CaseRow, now: Date) {
    const [u] = await this.db.select({ status: users.status }).from(users).where(eq(users.id, c.driverId));
    if (u?.status !== 'suspended') {
      // Throws while the driver still carries a parcel: the next round tries again.
      await this.drivers.suspend(null, c.driverId, 'لم يسدّد أمانة التحصيل بعد التنبيه الأخير (العقد، البند 6).');
    }
    await this.db.update(collectionCases).set({ status: 'ready', readyAt: now, nextAt: null, updatedAt: now }).where(eq(collectionCases.id, c.id));
    await this.db.insert(auditLog).values({ actorId: null, action: 'collection.ready', targetId: c.driverId, data: { case: c.number } });
  }

  private async settle(c: CaseRow, actorId: string | null, note: string, now: Date) {
    await this.db
      .update(collectionCases)
      .set({ status: 'settled', settledAt: now, settledNote: note, nextAt: null, updatedAt: now })
      .where(eq(collectionCases.id, c.id));
    await this.db.insert(auditLog).values({ actorId, action: 'collection.settled', targetId: c.driverId, data: { case: c.number, note } });
  }

  /* ---- The office ---- */

  private async get(id: string): Promise<CaseRow> {
    const [c] = await this.db.select().from(collectionCases).where(eq(collectionCases.id, id));
    if (!c) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return c;
  }

  private async move(c: CaseRow, from: CollectionStatus[], set: Partial<CaseRow>, actorId: string, action: string, data: Record<string, unknown>) {
    if (!from.includes(c.status)) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    const now = new Date();
    await this.db.transaction(async (tx) => {
      await tx.update(collectionCases).set({ ...set, updatedAt: now }).where(eq(collectionCases.id, c.id));
      await tx.insert(auditLog).values({ actorId, action, targetId: c.driverId, data: { case: c.number, ...data } });
    });
  }

  /** The office agreed a payment plan with the driver: notices stop while it holds. */
  async plan(actorId: string, id: string, note: string) {
    const c = await this.get(id);
    await this.move(c, ['notices', 'ready'], { status: 'plan', planNote: note, planBy: actorId, planAt: new Date(), nextAt: null }, actorId, 'collection.plan', { note });
    return this.list();
  }

  /** The plan was not kept: the next step is due at once. */
  async endPlan(actorId: string, id: string) {
    const c = await this.get(id);
    await this.move(c, ['plan'], { status: 'notices', nextAt: new Date() }, actorId, 'collection.plan_ended', {});
    await this.run();
    return this.list();
  }

  /** Only after all three notices ran out. */
  async toLawyer(actorId: string, id: string, note: string) {
    const c = await this.get(id);
    await this.move(c, ['ready'], { status: 'lawyer', lawyerAt: new Date(), lawyerBy: actorId, lawyerNote: note }, actorId, 'collection.lawyer', { note });
    return this.list();
  }

  /** Closed by hand, such as an amount settled outside the app. Paying in full closes a case by itself. */
  async close(actorId: string, id: string, note: string) {
    const c = await this.get(id);
    if (c.status === 'settled') throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    await this.settle(c, actorId, note, new Date());
    return this.list();
  }

  async list(status?: CollectionStatus, id?: string): Promise<CollectionCaseRow[]> {
    const rows = await this.db
      .select({
        c: collectionCases,
        name: users.name,
        phone: users.phone,
        owed: driverProfiles.cashOwed,
        sent: sql<number>`(select count(*)::int from collection_notices n where n.case_id = ${collectionCases.id})`,
        last: sql<Date | null>`(select max(n.sent_at) from collection_notices n where n.case_id = ${collectionCases.id})`,
      })
      .from(collectionCases)
      .innerJoin(users, eq(users.id, collectionCases.driverId))
      .innerJoin(driverProfiles, eq(driverProfiles.userId, collectionCases.driverId))
      .where(and(status ? eq(collectionCases.status, status) : undefined, id ? eq(collectionCases.id, id) : undefined))
      .orderBy(asc(sql`case ${collectionCases.status} when 'ready' then 0 when 'notices' then 1 when 'plan' then 2 when 'lawyer' then 3 else 4 end`), desc(collectionCases.openedAt))
      .limit(500);
    return rows.map(({ c, name, phone, owed, sent, last }) => ({
      id: c.id,
      number: c.number,
      driverId: c.driverId,
      driverName: name,
      driverPhone: phone,
      status: c.status,
      openedAt: c.openedAt.toISOString(),
      amountAtOpen: c.amountAtOpen,
      owedNow: Math.max(0, owed),
      noticesSent: sent,
      lastNoticeAt: last ? new Date(last).toISOString() : null,
      nextAt: c.nextAt?.toISOString() ?? null,
      updatedAt: c.updatedAt.toISOString(),
    }));
  }

  async notices(caseId: string): Promise<CollectionNoticeView[]> {
    const rows = await this.db.select().from(collectionNotices).where(eq(collectionNotices.caseId, caseId)).orderBy(asc(collectionNotices.number));
    return rows.map((n) => ({ number: n.number as 1 | 2 | 3, sentAt: n.sentAt.toISOString(), amount: n.amount, deadline: n.deadline?.toISOString() ?? null, smsSent: n.smsSent }));
  }

  /** One case, everything in it, for the printed statement the lawyer receives. */
  async statement(id: string): Promise<CollectionStatement> {
    const c = await this.get(id);
    const [row] = await this.list(undefined, id);
    const [d] = await this.db
      .select({ u: users, p: driverProfiles })
      .from(users)
      .innerJoin(driverProfiles, eq(driverProfiles.userId, users.id))
      .where(eq(users.id, c.driverId));
    const contract = await this.drivers.signedContract(c.driverId);
    const noticeRows = await this.db.select().from(collectionNotices).where(eq(collectionNotices.caseId, id)).orderBy(asc(collectionNotices.number));

    // The driver's account since they last owed nothing, oldest first.
    const since = c.owedSince ?? c.openedAt;
    const entries = await this.db
      .select({ e: ledgerEntries, number: orders.number })
      .from(ledgerEntries)
      .leftJoin(orders, eq(orders.id, ledgerEntries.orderId))
      .where(and(eq(ledgerEntries.account, 'driver'), eq(ledgerEntries.partyId, c.driverId), sql`${ledgerEntries.createdAt} >= ${since}`))
      .orderBy(asc(ledgerEntries.createdAt), asc(ledgerEntries.id));
    const lines = entries.map(({ e, number }) => ({
      at: e.createdAt.toISOString(),
      kind: e.kind,
      orderId: e.orderId,
      orderCode: number !== null ? orderCode(number) : null,
      amount: e.amount,
      ref: e.ref,
      note: e.note,
    }));

    // The orders whose cash the driver took, with their photos as evidence.
    const takenBy = new Map<string, number>();
    for (const l of lines) if (l.orderId && l.amount > 0) takenBy.set(l.orderId, (takenBy.get(l.orderId) ?? 0) + l.amount);
    const orderIds = [...takenBy.keys()];
    const orderRows = orderIds.length ? await this.db.select().from(orders).where(inArray(orders.id, orderIds)).orderBy(asc(orders.deliveredAt)) : [];
    const photoMap = await this.photos.forOrders(orderIds);
    const taken = lines.filter((l) => l.amount > 0).reduce((a, l) => a + l.amount, 0);
    const paid = -lines.filter((l) => l.amount < 0).reduce((a, l) => a + l.amount, 0);

    return {
      case: {
        ...row,
        owedSince: c.owedSince?.toISOString() ?? null,
        planNote: c.planNote,
        planAt: c.planAt?.toISOString() ?? null,
        readyAt: c.readyAt?.toISOString() ?? null,
        lawyerAt: c.lawyerAt?.toISOString() ?? null,
        lawyerNote: c.lawyerNote,
        settledAt: c.settledAt?.toISOString() ?? null,
        settledNote: c.settledNote,
      },
      driver: {
        name: d.u.name,
        phone: d.u.phone,
        nationalId: d.p.nationalId,
        licenceNumber: d.p.licenceNumber,
        vehicle: [d.p.vehicleType, d.p.vehicleModel].filter(Boolean).join(' · ') || null,
        plate: d.p.plate,
        registeredAt: d.p.registeredAt?.toISOString() ?? null,
      },
      contract: contract && { version: contract.version, signedAt: contract.signedAt, signatureUrl: contract.signatureUrl, witnessedBy: contract.witnessedBy },
      notices: noticeRows.map((n) => ({ number: n.number as 1 | 2 | 3, sentAt: n.sentAt.toISOString(), amount: n.amount, deadline: n.deadline?.toISOString() ?? null, smsSent: n.smsSent, text: n.text })),
      lines,
      orders: orderRows.map((o) => ({
        id: o.id,
        code: orderCode(o.number),
        deliveredAt: o.deliveredAt?.toISOString() ?? null,
        recipientName: o.recipientName,
        area: o.dropArea,
        goodsAmount: o.goodsAmount,
        collected: takenBy.get(o.id) ?? 0,
        photos: (photoMap.get(o.id) ?? []).filter((p) => p.kind === 'pickup' || p.kind === 'delivery').map((p) => ({ kind: p.kind, url: p.url })),
      })),
      totals: { taken, paid, owed: row.owedNow },
      generatedAt: new Date().toISOString(),
    };
  }

  /** The driver's own open case, for the app. */
  async forDriver(driverId: string): Promise<DriverCollectionView | null> {
    const [c] = await this.db
      .select({ c: collectionCases, owed: driverProfiles.cashOwed })
      .from(collectionCases)
      .innerJoin(driverProfiles, eq(driverProfiles.userId, collectionCases.driverId))
      .where(and(eq(collectionCases.driverId, driverId), inArray(collectionCases.status, ['notices', 'plan', 'ready', 'lawyer'])));
    if (!c) return null;
    return { status: c.c.status, owed: Math.max(0, c.owed), notices: await this.notices(c.c.id), plan: c.c.status === 'plan' ? c.c.planNote : null };
  }
}
