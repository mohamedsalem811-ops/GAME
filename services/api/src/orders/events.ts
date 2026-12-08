import { and, asc, count, eq, inArray } from 'drizzle-orm';
import type { OrderEventType, OrderEventView } from '@wasly/shared';
import type { Db } from '../db/database';
import { orderEvents, users } from '../db/schema';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** Adds a line to the order's timeline. */
export async function recordEvent(
  db: Db | Tx,
  orderId: string,
  type: OrderEventType,
  actorId: string | null,
  data?: Record<string, unknown>,
  at = new Date(),
) {
  await db.insert(orderEvents).values({ orderId, type, actorId, data: data ?? null, at });
}

/** The order's timeline, oldest first, with who did each step. */
export async function eventsFor(db: Db, orderId: string): Promise<OrderEventView[]> {
  const rows = await db
    .select({ type: orderEvents.type, at: orderEvents.at, data: orderEvents.data, name: users.name, role: users.role })
    .from(orderEvents)
    .leftJoin(users, eq(users.id, orderEvents.actorId))
    .where(eq(orderEvents.orderId, orderId))
    .orderBy(asc(orderEvents.at));
  return rows.map((r) => ({ type: r.type, at: r.at.toISOString(), by: r.name ?? null, data: r.data ?? null }));
}

/** How many times each driver gave back an order before pickup. */
export async function releaseCounts(db: Db, driverIds: string[]): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  if (!driverIds.length) return out;
  const rows = await db
    .select({ actorId: orderEvents.actorId, n: count() })
    .from(orderEvents)
    .where(and(eq(orderEvents.type, 'released'), inArray(orderEvents.actorId, driverIds)))
    .groupBy(orderEvents.actorId);
  for (const r of rows) out.set(r.actorId!, r.n);
  return out;
}
