import { HttpStatus, Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { and, desc, eq, gte, isNull, lt, sql, SQL } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import {
  addDays,
  CardGallery,
  CardKind,
  CardView,
  CLEAN_MONTH_DELIVERIES,
  DRIVER_MILESTONES,
  MONTH_CARD_HOUR,
  MyCards,
  pilotWeekStart,
  RELEASE_REASONS_NOT_COUNTED,
  shiftMonth,
  SHOP_MILESTONES,
  ShopMonth,
  STAR_WEEK_RATINGS,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { tripoliHour, tripoliToday } from '../common/tripoli-day';
import { APP_CONFIG, AppConfig } from '../config';
import { DB, Db } from '../db/database';
import { driverProfiles, sellerProfiles, shareCards, users } from '../db/schema';
import { FeaturesService } from '../features/features.service';
import { PilotService } from '../pilot/pilot.service';
import { PushService } from '../push/push.service';

const TZ = 'Africa/Tripoli';
const EVERY_MS = 15 * 60_000;
type Row = typeof shareCards.$inferSelect;
type Earned = { userId: string; kind: CardKind; period: string; earnedAt: Date; month?: ShopMonth };

/** Midnight in Tripoli at the start of YYYY-MM-DD. */
const dayStart = (d: string) => sql`(${d}::date::timestamp at time zone ${TZ})`;
const countOf = (c: { kind: CardKind; period: string }) => (c.kind === 'shop_count' || c.kind === 'driver_count' ? Number(c.period) : null);

/**
 * The shop's monthly card and the milestone cards of shops and drivers. A card is a row with a
 * secret link; one unique index makes sure each is earned, and announced, only once.
 */
@Injectable()
export class CardsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(CardsService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly features: FeaturesService,
    private readonly pilot: PilotService,
    private readonly push: PushService,
  ) {}

  onModuleInit() {
    if (this.config.NODE_ENV === 'test') return;
    this.timer = setInterval(() => this.run().catch((e) => this.log.error(`cards failed: ${e}`)), EVERY_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /* ---- Earning ---- */

  /** Everything that may be due: last month's cards, and any milestone the delivery step missed. */
  async run(now = new Date()): Promise<number> {
    const s = await this.features.settings();
    let made = 0;
    if (s.switches.shopCards.mode !== 'off') made += (await this.monthCards(now)) + (await this.counts('seller'));
    if (s.switches.driverMilestones.mode !== 'off') made += (await this.counts('driver')) + (await this.starWeeks(now)) + (await this.cleanMonths(now));
    return made;
  }

  /** Right after a delivery, without holding the driver up. The regular round picks up anything missed. */
  afterDelivery(sellerId: string, driverId: string) {
    void (async () => {
      if (await this.features.on('shopCards', sellerId)) await this.counts('seller', sellerId);
      if (await this.features.on('driverMilestones', driverId)) await this.counts('driver', driverId);
    })().catch((e) => this.log.warn(`milestone check failed: ${e}`));
  }

  /** Last month's card for every shop with enough deliveries: from the 1st at 10:00. */
  private async monthCards(now: Date): Promise<number> {
    const today = tripoliToday(now);
    if (today.endsWith('-01') && tripoliHour(now) < MONTH_CARD_HOUR) return 0;
    const month = shiftMonth(today.slice(0, 7), -1);
    const stats = await this.shopMonths(month);
    return this.give([...stats].map(([userId, m]) => ({ userId, kind: 'shop_month', period: month, month: m, earnedAt: now })), 'shopCards');
  }

  private async counts(role: 'seller' | 'driver', userId?: string): Promise<number> {
    const col = sql.raw(role === 'seller' ? 'o.seller_id' : 'o.driver_id');
    const steps = [...(role === 'seller' ? SHOP_MILESTONES : DRIVER_MILESTONES)];
    const kind: CardKind = role === 'seller' ? 'shop_count' : 'driver_count';
    // The delivery that reached each count, by its own time, so a late card keeps the right date.
    const rows = await this.rows<{ user_id: string; n: number; at: string }>(sql`
      select d.user_id, d.n::int as n, d.at from (
        select ${col} as user_id, o.delivered_at as at, row_number() over (partition by ${col} order by o.delivered_at, o.id) as n
        from orders o where o.status = 'delivered' and o.delivered_at is not null and ${userId ? sql`${col} = ${userId}` : sql`${col} is not null`}
      ) d
      where d.n in (${sql.join(steps.map((n) => sql`${n}`), sql`, `)})
        and not exists (select 1 from share_cards c where c.user_id = d.user_id and c.kind = ${kind} and c.period = d.n::text)
      order by d.user_id, d.n`);
    return this.give(rows.map((r) => ({ userId: r.user_id, kind, period: String(r.n), earnedAt: new Date(r.at) })), role === 'seller' ? 'shopCards' : 'driverMilestones');
  }

  /** The last finished week (Saturday to Friday): at least ten ratings, every one of them 5. */
  private async starWeeks(now: Date): Promise<number> {
    const end = pilotWeekStart(tripoliToday(now));
    const start = addDays(end, -7);
    const rows = await this.rows<{ user_id: string }>(sql`
      select o.driver_id as user_id from orders o
      where o.driver_id is not null and o.rating_stars is not null and o.rated_at >= ${dayStart(start)} and o.rated_at < ${dayStart(end)}
      group by 1 having count(*) >= ${STAR_WEEK_RATINGS} and min(o.rating_stars) = 5`);
    return this.give(rows.map((r) => ({ userId: r.user_id, kind: 'driver_star_week', period: start, earnedAt: now })), 'driverMilestones');
  }

  /** The last finished month: a working driver who gave no order back (the shop's own faults aside). */
  private async cleanMonths(now: Date): Promise<number> {
    const thisMonth = tripoliToday(now).slice(0, 7);
    const month = shiftMonth(thisMonth, -1);
    const from = dayStart(`${month}-01`);
    const to = dayStart(`${thisMonth}-01`);
    const rows = await this.rows<{ user_id: string }>(sql`
      select o.driver_id as user_id from orders o
      where o.driver_id is not null and o.status = 'delivered' and o.delivered_at >= ${from} and o.delivered_at < ${to}
        and not exists (
          select 1 from order_events e where e.type = 'released' and e.actor_id = o.driver_id and e.at >= ${from} and e.at < ${to}
            and coalesce(e.data->>'reason', '') not in (${sql.join(RELEASE_REASONS_NOT_COUNTED.map((r) => sql`${r}`), sql`, `)}))
      group by 1 having count(*) >= ${CLEAN_MONTH_DELIVERIES}`);
    return this.give(rows.map((r) => ({ userId: r.user_id, kind: 'driver_clean_month', period: month, earnedAt: now })), 'driverMilestones');
  }

  /** Saves the cards not given before, and tells each person once: about their newest one. */
  private async give(list: Earned[], feature: 'shopCards' | 'driverMilestones'): Promise<number> {
    const tell = new Map<string, Earned>();
    let made = 0;
    for (const c of list) {
      if (!(await this.features.on(feature, c.userId))) continue;
      const [row] = await this.db
        .insert(shareCards)
        .values({ token: randomBytes(18).toString('base64url'), userId: c.userId, kind: c.kind, period: c.period, month: c.month ?? null, earnedAt: c.earnedAt })
        .onConflictDoNothing()
        .returning({ token: shareCards.token });
      if (!row) continue;
      made++;
      tell.set(c.userId, c);
    }
    for (const c of tell.values()) this.push.cardReady(c.userId, { kind: c.kind, period: c.period, count: countOf(c) });
    return made;
  }

  /* ---- The month's numbers ---- */

  /**
   * One month for every shop with enough deliveries. A delivery is timed from when it could start
   * (made, customer's place known, and any hold over). On time: before the customer's window ended, or
   * with no window, within the delivery target on the pilot page.
   */
  async shopMonths(month: string): Promise<Map<string, ShopMonth>> {
    const min = Math.max(1, (await this.features.settings()).numbers.monthlyCardMinimum);
    const target = (await this.pilot.settings()).targets.deliveryMinutes;
    const from = dayStart(`${month}-01`);
    const to = dayStart(`${shiftMonth(month, 1)}-01`);
    const prev = dayStart(`${shiftMonth(month, -1)}-01`);
    const rows = await this.rows<{ seller_id: string; n: number; on_time: string | null; minutes: string | null; stars: string | null; before: number; areas: { nameAr: string; nameEn: string }[] | null }>(sql`
      with d as (
        select o.seller_id, o.drop_zone_id, o.delivered_at, o.window_end, o.rating_stars,
          greatest(o.created_at, o.ready_from,
            coalesce(o.location_shared_at, (select min(e.at) from order_events e where e.order_id = o.id and e.type = 'located'))) as start_at
        from orders o where o.status = 'delivered' and o.delivered_at >= ${from} and o.delivered_at < ${to}),
      z as (
        select seller_id, jsonb_agg(jsonb_build_object('nameAr', name_ar, 'nameEn', name_en) order by rn) as areas from (
          select d.seller_id, zones.name_ar, zones.name_en, row_number() over (partition by d.seller_id order by count(*) desc, zones.name_ar) as rn
          from d join zones on zones.id = d.drop_zone_id group by d.seller_id, zones.id, zones.name_ar, zones.name_en) r
        where rn <= 3 group by seller_id),
      p as (
        select seller_id, count(*)::int as n from orders
        where status = 'delivered' and delivered_at >= ${prev} and delivered_at < ${from} group by 1)
      select d.seller_id, count(*)::int as n,
        avg(case when d.delivered_at <= coalesce(d.window_end, d.start_at + make_interval(mins => ${Math.round(target)}::int)) then 100.0 else 0 end) as on_time,
        avg(extract(epoch from d.delivered_at - d.start_at) / 60) filter (where d.delivered_at > d.start_at) as minutes,
        avg(d.rating_stars) as stars, coalesce(max(p.n), 0)::int as before, z.areas
      from d join users u on u.id = d.seller_id and u.deleted_at is null
      left join z on z.seller_id = d.seller_id left join p on p.seller_id = d.seller_id
      group by d.seller_id, z.areas having count(*) >= ${min} order by n desc, d.seller_id`);
    return new Map(
      rows.map((r) => [
        r.seller_id,
        {
          deliveries: r.n,
          onTime: r.on_time === null ? null : Math.round(Number(r.on_time)),
          minutes: r.minutes === null ? null : Math.round(Number(r.minutes)),
          areas: r.areas ?? [],
          stars: r.stars === null ? null : Math.round(Number(r.stars) * 10) / 10,
          // A tiny month before makes a meaningless percentage.
          change: r.before >= min ? Math.round(((r.n - r.before) / r.before) * 100) : null,
        },
      ]),
    );
  }

  /* ---- Showing ---- */

  /** This person's cards, newest first; empty while the feature is off for them. */
  async mine(userId: string, role: string): Promise<MyCards> {
    const p = await this.person(userId);
    const on = await this.features.on(role === 'driver' ? 'driverMilestones' : 'shopCards', userId);
    if (!on || !p) return { cards: [], fullName: p?.fullName ?? false };
    const rows = await this.db.select().from(shareCards).where(eq(shareCards.userId, userId)).orderBy(desc(shareCards.earnedAt), desc(shareCards.createdAt)).limit(60);
    return { cards: rows.map((r) => this.view(r, p)), fullName: p.fullName };
  }

  async setFullName(driverId: string, fullName: boolean): Promise<MyCards> {
    await this.db.update(driverProfiles).set({ cardFullName: fullName, updatedAt: new Date() }).where(eq(driverProfiles.userId, driverId));
    return this.mine(driverId, 'driver');
  }

  /** The card behind a shared link. */
  async byToken(token: string): Promise<CardView> {
    const row = await this.db.query.shareCards.findFirst({ where: eq(shareCards.token, token) });
    const p = row && (await this.person(row.userId));
    if (!row || !p) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return this.view(row, p);
  }

  /** The office: the month's top shops and every card earned in it. */
  async gallery(month: string): Promise<CardGallery> {
    const stats = await this.shopMonths(month);
    const people = new Map(
      (
        await this.db
          .select({ id: users.id, role: users.role, name: users.name, shop: sellerProfiles.shopName, fullName: driverProfiles.cardFullName })
          .from(users)
          .leftJoin(sellerProfiles, eq(sellerProfiles.userId, users.id))
          .leftJoin(driverProfiles, eq(driverProfiles.userId, users.id))
          .where(isNull(users.deletedAt))
      ).map((u) => [u.id, u]),
    );
    const monthCards = await this.db.select().from(shareCards).where(and(eq(shareCards.kind, 'shop_month'), eq(shareCards.period, month)));
    const card = new Map(monthCards.map((c) => [c.userId, c]));
    const earned = await this.db
      .select()
      .from(shareCards)
      .where(and(sql`${shareCards.kind} <> 'shop_month'`, gte(shareCards.earnedAt, dayStart(`${month}-01`)), lt(shareCards.earnedAt, dayStart(`${shiftMonth(month, 1)}-01`))))
      .orderBy(desc(shareCards.earnedAt))
      .limit(100);
    return {
      month,
      // Where a card was made, its own numbers: the dashboard and the picture always agree.
      shops: [...stats].map(([id, m]) => ({ id, name: people.get(id)?.shop ?? people.get(id)?.name ?? null, month: card.get(id)?.month ?? m, token: card.get(id)?.token ?? null })),
      milestones: earned.flatMap((c) => {
        const u = people.get(c.userId);
        if (!u) return [];
        const name = u.shop ?? u.name;
        return [{ userId: c.userId, name, role: u.role as 'seller' | 'driver', card: this.view(c, { name: name ?? '', fullName: !!u.fullName, driver: u.role === 'driver' }) }];
      }),
      cardBase: this.config.PUBLIC_TRACK_URL.replace(/\/$/, ''),
    };
  }

  private async person(userId: string) {
    const [u] = await this.db
      .select({ role: users.role, name: users.name, shop: sellerProfiles.shopName, fullName: driverProfiles.cardFullName })
      .from(users)
      .leftJoin(sellerProfiles, eq(sellerProfiles.userId, users.id))
      .leftJoin(driverProfiles, eq(driverProfiles.userId, users.id))
      .where(and(eq(users.id, userId), isNull(users.deletedAt)));
    return u ? { name: (u.role === 'driver' ? u.name : (u.shop ?? u.name)) ?? '', fullName: !!u.fullName, driver: u.role === 'driver' } : null;
  }

  private view(r: Row, p: { name: string; fullName: boolean; driver: boolean }): CardView {
    return {
      token: r.token,
      kind: r.kind,
      period: r.period,
      name: p.driver && !p.fullName ? p.name.trim().split(/\s+/)[0] : p.name,
      count: countOf(r),
      month: r.month,
      earnedAt: r.earnedAt.toISOString(),
    };
  }

  private async rows<T>(q: SQL): Promise<T[]> {
    return (await this.db.execute(q)).rows as T[];
  }
}
