import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { desc, eq, sql, SQL } from 'drizzle-orm';
import {
  addDays,
  DEFAULT_PILOT_SETTINGS,
  PILOT_METRICS,
  PilotMetric,
  PilotSettings,
  pilotSettingsSchema,
  pilotStatus,
  PilotValue,
  PilotView,
  PilotWeek,
  pilotWeekStart,
} from '@wasly/shared';
import { APP_CONFIG, AppConfig } from '../config';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, pilotReports, users } from '../db/schema';
import { FinanceService } from '../money/finance.service';
import { SMS_SENDER, SmsSender } from '../sms/sms-sender';

const TZ = 'Africa/Tripoli';
const KEY = 'pilot';
const num = (v: unknown) => Number(v ?? 0);
const round1 = (v: unknown) => (v === null || v === undefined ? null : Math.round(Number(v) * 10) / 10);
const pct = (part: number, whole: number) => (whole ? Math.round((part / whole) * 1000) / 10 : null);

/** Today's date in Tripoli, YYYY-MM-DD. */
export function tripoliToday(now = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/**
 * The pilot scorecard: the plan's nine targets, week by week (Saturday to Friday).
 * A finished week is saved once, on Saturday morning, and the super admin gets a short SMS.
 */
@Injectable()
export class PilotService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(PilotService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    private readonly finance: FinanceService,
  ) {}

  onModuleInit() {
    if (this.config.NODE_ENV === 'test') return;
    const run = () => this.closeLastWeek().catch((e) => this.log.error(`pilot week close failed: ${e}`));
    setTimeout(run, 90_000).unref();
    this.timer = setInterval(run, 3600_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /* ---- Settings: the targets, changed by the super admin ---- */

  async settings(): Promise<PilotSettings> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, KEY) });
    const saved = (row?.value ?? {}) as Partial<PilotSettings>;
    const parsed = pilotSettingsSchema.safeParse({ ...DEFAULT_PILOT_SETTINGS, ...saved, targets: { ...DEFAULT_PILOT_SETTINGS.targets, ...(saved.targets ?? {}) } });
    return parsed.success ? parsed.data : DEFAULT_PILOT_SETTINGS;
  }

  async updateSettings(actorId: string, value: PilotSettings): Promise<PilotSettings> {
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: KEY, value, updatedBy: actorId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actorId, updatedAt: new Date() } });
      await tx.insert(auditLog).values({ actorId, action: 'settings.pilot', data: value });
    });
    return value;
  }

  /* ---- The scorecard ---- */

  /** The week running now, then the saved weeks, newest first. Past weeks are judged against today's targets. */
  async view(weeks = 8, now = new Date()): Promise<PilotView> {
    const settings = await this.settings();
    const start = pilotWeekStart(tripoliToday(now));
    const current = await this.measure(start, settings, now);
    const saved = await this.db.select().from(pilotReports).orderBy(desc(pilotReports.weekStart)).limit(weeks - 1);
    const past = saved.filter((r) => r.weekStart !== start).map((r) => this.judge(r.data as PilotWeek, settings));
    return { settings, weeks: [current, ...past] };
  }

  /** Saves last week once it is over, and tells the super admin. Safe to call any time. */
  async closeLastWeek(now = new Date()): Promise<PilotWeek | null> {
    const start = addDays(pilotWeekStart(tripoliToday(now)), -7);
    const exists = await this.db.query.pilotReports.findFirst({ where: eq(pilotReports.weekStart, start), columns: { weekStart: true } });
    if (exists) return null;
    const settings = await this.settings();
    const week = await this.measure(start, settings, now);
    // A week before the first order is not worth a report.
    if (week.volume.orders === 0) return null;
    const [saved] = await this.db.insert(pilotReports).values({ weekStart: start, data: week }).onConflictDoNothing().returning({ weekStart: pilotReports.weekStart });
    if (saved && settings.smsSummary) await this.tellSuperAdmins(week);
    return week;
  }

  private async tellSuperAdmins(week: PilotWeek) {
    const admins = await this.db.select({ phone: users.phone }).from(users).where(sql`${users.role} = 'super_admin' and ${users.status} = 'active'`);
    const text = `وصّلي، أسبوع ${week.start}: ${week.met} من ${week.measured} أهداف تحققت. ${week.volume.delivered} طلبًا سُلّم. التفاصيل في لوحة التحكم ← التجربة.`;
    for (const a of admins) await this.sms.send(a.phone, text).catch((e) => this.log.warn(`pilot SMS failed: ${e}`));
  }

  private judge(week: PilotWeek, settings: PilotSettings): PilotWeek {
    const metrics = { ...week.metrics };
    let met = 0;
    let measured = 0;
    for (const m of PILOT_METRICS) {
      const v = metrics[m];
      const status = pilotStatus(m, v.value, v.sample, settings.targets[m]);
      metrics[m] = { ...v, status };
      if (status !== 'no_data') measured++;
      if (status === 'met') met++;
    }
    return { ...week, metrics, met, measured };
  }

  private async rows<T>(q: SQL): Promise<T[]> {
    return (await this.db.execute(q)).rows as T[];
  }

  /** One week's numbers, Saturday 00:00 to the next Saturday 00:00 in Tripoli (or now, for this week). */
  async measure(start: string, settings: PilotSettings, now = new Date()): Promise<PilotWeek> {
    const end = addDays(start, 6);
    const from = sql`((${start}::date)::timestamp at time zone ${TZ})`;
    const until = sql`(((${end}::date) + 1)::timestamp at time zone ${TZ})`;
    const inWeek = (col: SQL) => sql`${col} >= ${from} and ${col} < ${until}`;
    const current = now < new Date(`${addDays(start, 7)}T00:00:00+02:00`);

    const [o] = await this.rows<Record<string, unknown>>(sql`
      select count(*) as orders,
        count(*) filter (where o.status = 'delivered') as delivered,
        count(distinct o.seller_id) as sellers,
        -- Driver search to acceptance.
        percentile_cont(0.5) within group (order by extract(epoch from o.assigned_at - coalesce(o.dispatch_started_at, o.created_at)) / 60)
          filter (where o.assigned_at is not null) as accept_minutes,
        count(*) filter (where o.assigned_at is not null) as accepted,
        -- Searched for a driver; a seller cancelling in the first 5 minutes is not counted against us.
        count(*) filter (where o.dispatch_started_at is not null and not (o.assigned_at is null and o.status = 'cancelled'
          and o.cancelled_at < o.dispatch_started_at + interval '5 minutes')) as searched,
        count(*) filter (where o.dispatch_started_at is not null and o.assigned_at is not null) as found,
        percentile_cont(0.5) within group (order by extract(epoch from o.delivered_at - o.assigned_at) / 60)
          filter (where o.delivered_at is not null and o.assigned_at is not null) as delivery_minutes,
        count(*) filter (where o.delivered_at is not null and o.assigned_at is not null) as timed,
        count(*) filter (where o.assigned_at is not null and o.status in ('delivered', 'failed', 'returned')) as ended,
        avg(o.rating_stars) as rating,
        count(o.rating_stars) as ratings
      from orders o where ${inWeek(sql`o.created_at`)}`);

    const [ev] = await this.rows<{ assigned: number; released: number }>(sql`
      select count(*) filter (where e.type = 'assigned') as assigned,
        -- Given back by the driver; the office taking a job away is not the driver's doing.
        count(*) filter (where e.type = 'released' and coalesce(e.data->>'by', '') <> 'office') as released
      from order_events e where ${inWeek(sql`e.at`)}`);

    const [daily] = await this.rows<{ avg: number | null; driver_days: number; drivers: number }>(sql`
      with d as (
        select o.driver_id, (o.delivered_at at time zone ${TZ})::date as day, count(*) as n
        from orders o where o.status = 'delivered' and ${inWeek(sql`o.delivered_at`)} group by 1, 2)
      select avg(n) as avg, count(*) as driver_days, count(distinct driver_id) as drivers from d`);

    // Sellers who placed any order in the 30 days to the week's end (or now), and how many came back
    // on a second day. A seller whose only order went unserved still counts: they did not come back.
    const repeatEnd = current ? sql`${now}::timestamptz` : until;
    const [repeat] = await this.rows<{ sellers: number; repeat: number }>(sql`
      with s as (
        select o.seller_id, count(distinct (o.created_at at time zone ${TZ})::date) as days
        from orders o where o.created_at >= ${repeatEnd} - interval '30 days' and o.created_at < ${repeatEnd}
        group by 1)
      select count(*) as sellers, count(*) filter (where days >= 2) as repeat from s`);

    // Cash past its settlement deadline, as it stands now.
    const money = await this.finance.settings();
    const [cash] = await this.rows<{ owed: number; drivers: number }>(sql`
      select coalesce(sum(p.cash_owed), 0) as owed, count(*) as drivers from driver_profiles p
      where p.cash_owed > 0 and p.cash_owed_since < ${now}::timestamptz - make_interval(hours => ${money.settlementHours})`);
    const [holding] = await this.rows<{ n: number }>(sql`select count(*) as n from driver_profiles p where p.cash_owed > 0`);

    const values: Record<PilotMetric, { value: number | null; sample: number }> = {
      acceptMinutes: { value: round1(o.accept_minutes), sample: num(o.accepted) },
      foundDriver: { value: pct(num(o.found), num(o.searched)), sample: num(o.searched) },
      deliveryMinutes: { value: round1(o.delivery_minutes), sample: num(o.timed) },
      deliverySuccess: { value: pct(num(o.delivered), num(o.ended)), sample: num(o.ended) },
      driverRelease: { value: pct(num(ev.released), num(ev.assigned)), sample: num(ev.assigned) },
      driverDaily: { value: round1(daily.avg), sample: num(daily.driver_days) },
      sellerRepeat: { value: pct(num(repeat.repeat), num(repeat.sellers)), sample: num(repeat.sellers) },
      // Measured whenever any driver has handled cash, so "nothing overdue" counts as met.
      cashOverdue: { value: num(cash.owed), sample: Math.max(num(holding.n), num(daily.drivers)) },
      rating: { value: round1(o.rating), sample: num(o.ratings) },
    };
    const metrics = Object.fromEntries(PILOT_METRICS.map((m) => [m, { ...values[m], status: 'no_data' } as PilotValue])) as Record<PilotMetric, PilotValue>;

    return this.judge(
      {
        start,
        end,
        current,
        metrics,
        volume: { orders: num(o.orders), delivered: num(o.delivered), sellers: num(o.sellers), drivers: num(daily.drivers) },
        met: 0,
        measured: 0,
      },
      settings,
    );
  }
}
