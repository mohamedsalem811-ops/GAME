import { and, eq, sql } from 'drizzle-orm';
import { DEFAULT_INCENTIVES, DriverIncentives, driverIncentivesSchema, DriverIncentiveView } from '@wasly/shared';
import { tripoliToday } from '../common/tripoli-day';
import type { Db } from '../db/database';
import { appSettings, OrderRow, orders } from '../db/schema';
import { post, Tx } from './ledger';

export const INCENTIVES_KEY = 'driver_incentives';

export async function readIncentives(db: Db | Tx): Promise<DriverIncentives> {
  const [row] = await db.select().from(appSettings).where(eq(appSettings.key, INCENTIVES_KEY));
  const stored = (row?.value as Partial<DriverIncentives>) ?? {};
  const parsed = driverIncentivesSchema.safeParse({
    ...DEFAULT_INCENTIVES,
    ...stored,
    launch: { ...DEFAULT_INCENTIVES.launch, ...(stored.launch ?? {}) },
    daily: { ...DEFAULT_INCENTIVES.daily, ...(stored.daily ?? {}) },
  });
  return parsed.success ? parsed.data : DEFAULT_INCENTIVES;
}

/** Bonuses count on this Tripoli day. */
export const incentivesOn = (s: DriverIncentives, day: string) => s.enabled && (!s.endsOn || day <= s.endsOn);

const onDay = (day: string) => sql`(${orders.deliveredAt} at time zone 'Africa/Tripoli')::date = ${day}::date`;

async function deliveredCounts(db: Db | Tx, driverId: string, day: string) {
  const [r] = await db
    .select({
      all: sql<number>`count(*)::int`,
      today: sql<number>`(count(*) filter (where ${onDay(day)}))::int`,
    })
    .from(orders)
    .where(and(eq(orders.driverId, driverId), eq(orders.status, 'delivered')));
  return { all: r?.all ?? 0, today: r?.today ?? 0 };
}

/**
 * Inside the delivery's transaction, once it is marked delivered: the launch bonus on a new
 * driver's first deliveries, and the daily-target bonus on the delivery that reaches it.
 * Wasly pays both. Returns what this delivery earned on top.
 */
export async function postBonuses(tx: Tx, o: OrderRow, actorId: string, s: DriverIncentives): Promise<{ launch: number; target: number }> {
  const none = { launch: 0, target: 0 };
  if (!o.driverId || !o.deliveredAt) return none;
  const day = tripoliToday(o.deliveredAt);
  if (!incentivesOn(s, day)) return none;
  const n = await deliveredCounts(tx, o.driverId, day);
  const pay = async (kind: 'launch_bonus' | 'target_bonus', amount: number) =>
    (await post(tx, { kind, orderId: o.id, actorId }, [
      { account: 'driver', partyId: o.driverId, amount: -amount },
      { account: 'revenue', amount },
    ]))
      ? amount
      : 0;
  const launch = s.launch.amount > 0 && n.all <= s.launch.firstDeliveries ? await pay('launch_bonus', s.launch.amount) : 0;
  const target = s.daily.amount > 0 && s.daily.deliveries > 0 && n.today === s.daily.deliveries ? await pay('target_bonus', s.daily.amount) : 0;
  return { launch, target };
}

/** For the driver's work screen; null while bonuses are off. */
export async function incentiveView(db: Db, driverId: string, s: DriverIncentives, now = new Date()): Promise<DriverIncentiveView | null> {
  const day = tripoliToday(now);
  if (!incentivesOn(s, day)) return null;
  const n = await deliveredCounts(db, driverId, day);
  const left = Math.max(0, s.launch.firstDeliveries - n.all);
  return {
    launch: s.launch.amount > 0 && left > 0 ? { amount: s.launch.amount, left } : null,
    daily: s.daily.amount > 0 && s.daily.deliveries > 0 ? { target: s.daily.deliveries, done: n.today, amount: s.daily.amount, reached: n.today >= s.daily.deliveries } : null,
    endsOn: s.endsOn || null,
  };
}
