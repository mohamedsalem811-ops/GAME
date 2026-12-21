import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, eq, ilike, inArray, ne, or, sql } from 'drizzle-orm';
import {
  normalizeLibyanPhone,
  orderCode,
  SearchResults,
  TowerAlert,
  TowerDriver,
  TowerOrder,
  TowerSeverity,
  TowerStage,
  TowerView,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { DB, Db } from '../db/database';
import { auditLog, driverProfiles, orderOffers, orders, OrderRow, sellerProfiles, users, zones } from '../db/schema';
import { ACTIVE_JOB, DispatchService } from '../dispatch/dispatch.service';
import { recordEvent } from '../orders/events';
import { PushService } from '../push/push.service';
import { readFinanceSettings } from '../money/finance-settings';
import { hasCurrentContract } from '../drivers/drivers.service';

const ACTIVE = ['awaiting_location', 'pending', 'assigned', 'picked_up', 'failed'] as const;
const SEVERITY_RANK: Record<TowerSeverity, number> = { urgent: 0, soon: 1, watch: 2 };

/** Start of today in Tripoli (UTC+2, no daylight saving). */
function tripoliDayStart(now: Date) {
  const local = new Date(now.getTime() + 2 * 3600_000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) - 2 * 3600_000);
}

/**
 * The dispatcher's view of the city, the problems that need a person,
 * moving an order to a driver by hand, and the quick search.
 */
@Injectable()
export class TowerService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly dispatch: DispatchService,
    private readonly push: PushService,
  ) {}

  async view(now = new Date()): Promise<TowerView> {
    const s = await this.dispatch.settings();
    const money = await readFinanceSettings(this.db);
    const mins = (d: Date | null) => (d ? (now.getTime() - d.getTime()) / 60_000 : 0);

    const rows = await this.db
      .select({ order: orders, sellerName: users.name, sellerPhone: users.phone, shopName: sellerProfiles.shopName })
      .from(orders)
      .innerJoin(users, eq(users.id, orders.sellerId))
      .leftJoin(sellerProfiles, eq(sellerProfiles.userId, orders.sellerId))
      .where(inArray(orders.status, [...ACTIVE]))
      .orderBy(orders.createdAt)
      .limit(500);

    const zoneRows = await this.db.select({ id: zones.id, nameAr: zones.nameAr, nameEn: zones.nameEn }).from(zones);
    const zoneName = new Map(zoneRows.map((z) => [z.id, `${z.nameAr} · ${z.nameEn}`]));

    // Drivers worth showing: online, on an order, or holding cash.
    const driverRows = await this.db
      .select({ user: users, p: driverProfiles })
      .from(users)
      .innerJoin(driverProfiles, eq(driverProfiles.userId, users.id))
      .where(
        and(
          eq(users.role, 'driver'),
          eq(users.status, 'active'),
          or(
            eq(driverProfiles.online, true),
            ne(driverProfiles.cashOwed, 0),
            sql`exists (select 1 from orders j where j.driver_id = ${users.id} and j.status in ('assigned', 'picked_up', 'failed'))`,
          ),
        ),
      );

    const jobOf = new Map<string, string>();
    for (const r of rows) if (r.order.driverId && (ACTIVE_JOB as readonly string[]).includes(r.order.status)) jobOf.set(r.order.driverId, r.order.id);

    const lateBefore = now.getTime() - money.settlementHours * 3600_000;
    const drivers: TowerDriver[] = driverRows.map(({ user, p }) => {
      const late = p.cashOwed > 0 && !!p.cashOwedSince && p.cashOwedSince.getTime() < lateBefore;
      return {
        id: user.id,
        name: user.name,
        phone: user.phone,
        vehicle: p.vehicleType,
        online: p.online,
        lat: p.lastLat,
        lng: p.lastLng,
        lastSeenAt: p.lastLocationAt?.toISOString() ?? null,
        orderId: jobOf.get(user.id) ?? null,
        cashOwed: p.cashOwed,
        blocked: late ? 'late' : p.cashOwed > money.driverCashLimit ? 'limit' : null,
      };
    });
    const driverById = new Map(driverRows.map((d) => [d.user.id, d.p]));

    // Steps the drivers' phones saved with no signal, and saved steps refused with nothing done since.
    const ids = rows.map((r) => r.order.id);
    const offline = ids.length
      ? (
          await this.db.execute<{ order_id: string; later: number; refused_at: Date | null; step: string | null; code: string | null }>(sql`
            select e.order_id,
              count(*) filter (where e.data->>'savedOffline' = 'true')::int as later,
              max(e.at) filter (where e.type = 'step_refused' and not exists (
                select 1 from order_events n where n.order_id = e.order_id and n.type <> 'step_refused' and n.at > e.at and n.type <> 'call')) as refused_at,
              (array_agg(e.data->>'step' order by e.at desc) filter (where e.type = 'step_refused'))[1] as step,
              (array_agg(e.data->>'code' order by e.at desc) filter (where e.type = 'step_refused'))[1] as code
            from order_events e where e.order_id in (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})
            group by e.order_id`)
        ).rows
      : [];
    const offlineOf = new Map(offline.map((r) => [r.order_id, r]));

    const alerts: TowerAlert[] = [];
    const add = (a: TowerAlert) => alerts.push(a);
    const iso = (d: Date | null) => d?.toISOString() ?? null;

    const list: TowerOrder[] = rows.map(({ order: o, sellerName, sellerPhone, shopName }) => {
      const stage: TowerStage =
        o.status === 'assigned' ? 'to_pickup' : o.status === 'picked_up' ? 'to_drop' : o.status === 'failed' ? 'returning' : 'searching';
      const base = { orderId: o.id, driverId: o.driverId };

      if (o.status === 'pending' && o.noDriverAt) add({ ...base, kind: 'no_driver', severity: 'urgent', since: o.noDriverAt.toISOString(), data: { round: o.dispatchRound } });
      if (o.status === 'awaiting_location' && mins(o.createdAt) >= s.pinWaitMinutes) add({ ...base, kind: 'pin_wait', severity: 'watch', since: o.createdAt.toISOString() });
      const off = offlineOf.get(o.id);
      if (off?.refused_at) add({ ...base, kind: 'step_refused', severity: 'urgent', since: new Date(off.refused_at).toISOString(), data: { step: off.step ?? '', code: off.code ?? '' } });
      // A delivery window about to be missed: before it happens, so the office can act.
      if (o.windowEnd && ['pending', 'assigned', 'picked_up'].includes(o.status)) {
        const margin = (o.status === 'picked_up' ? 10 : 30) * 60_000;
        const from = new Date(o.windowEnd.getTime() - margin);
        if (now >= from) add({ ...base, kind: 'window_late', severity: now >= o.windowEnd ? 'urgent' : 'soon', since: from.toISOString(), data: { end: o.windowEnd.toISOString() } });
      }
      if (o.status === 'failed') add({ ...base, kind: 'failed', severity: 'soon', since: (o.failedAt ?? now).toISOString(), data: { reason: o.failReason ?? '' } });
      if (o.status === 'assigned' && o.arrivedPickupAt && mins(o.arrivedPickupAt) >= s.pickupWaitMinutes) {
        add({ ...base, kind: 'pickup_wait', severity: 'soon', since: o.arrivedPickupAt.toISOString() });
      }
      if (o.status === 'picked_up' && o.arrivedDropAt) {
        if (o.paymentMethod === 'transfer' && !o.transferConfirmedAt) {
          add({ ...base, kind: 'transfer_wait', severity: 'urgent', since: o.arrivedDropAt.toISOString() });
        } else if (mins(o.arrivedDropAt) >= s.dropWaitMinutes) {
          add({ ...base, kind: 'drop_wait', severity: 'soon', since: o.arrivedDropAt.toISOString() });
        }
      }
      // A driver who should be moving: on the way, not waiting at a stop.
      const waitingAtStop = (o.status === 'assigned' && o.arrivedPickupAt) || (o.status === 'picked_up' && o.arrivedDropAt);
      if (o.driverId && (ACTIVE_JOB as readonly string[]).includes(o.status) && !waitingAtStop) {
        const p = driverById.get(o.driverId);
        const last = p?.lastLocationAt ?? null;
        const start = o.status === 'picked_up' ? o.pickedUpAt : o.status === 'failed' ? o.failedAt : o.assignedAt;
        // Count from the later of the last report and the step's start: the clock starts fresh each step.
        const from = last && start ? (last > start ? last : start) : (last ?? start);
        if (from && mins(from) >= s.stalledMinutes) {
          add({ ...base, kind: 'stalled', severity: mins(from) >= s.stalledMinutes * 2 ? 'urgent' : 'soon', since: from.toISOString() });
        }
      }

      return {
        id: o.id,
        code: orderCode(o.number),
        status: o.status,
        stage,
        createdAt: o.createdAt.toISOString(),
        assignedAt: iso(o.assignedAt),
        arrivedPickupAt: iso(o.arrivedPickupAt),
        pickedUpAt: iso(o.pickedUpAt),
        arrivedDropAt: iso(o.arrivedDropAt),
        dispatchRound: o.dispatchRound,
        sentLater: offlineOf.get(o.id)?.later ?? 0,
        vehicle: o.vehicle,
        paymentMethod: o.paymentMethod,
        cashToCollect: o.quote?.driverCollects ?? 0,
        seller: { id: o.sellerId, name: sellerName, shopName, phone: sellerPhone },
        recipient: { name: o.recipientName, phone: o.recipientPhone },
        pickup: { lat: o.pickupLat, lng: o.pickupLng, zone: zoneName.get(o.pickupZoneId) ?? null },
        drop: { lat: o.dropLat, lng: o.dropLng, zone: o.dropZoneId ? (zoneName.get(o.dropZoneId) ?? null) : null },
        driverId: o.driverId,
        readyFrom: iso(o.readyFrom),
        window: o.windowKind && o.windowStart && o.windowEnd ? { kind: o.windowKind, start: o.windowStart.toISOString(), end: o.windowEnd.toISOString() } : null,
        handling: o.handling,
      };
    });

    for (const d of drivers) {
      const p = driverById.get(d.id)!;
      if (d.blocked === 'late') add({ kind: 'driver_late', severity: 'soon', since: p.cashOwedSince!.toISOString(), orderId: null, driverId: d.id, data: { owed: d.cashOwed } });
      else if (d.blocked === 'limit') add({ kind: 'driver_limit', severity: 'watch', since: (p.cashOwedSince ?? now).toISOString(), orderId: null, driverId: d.id, data: { owed: d.cashOwed } });
    }
    alerts.sort((a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.since.localeCompare(b.since));

    const dayStart = tripoliDayStart(now);
    const [today] = await this.db
      .select({
        delivered: sql<number>`count(*) filter (where ${orders.deliveredAt} >= ${dayStart})::int`,
        avgPickup: sql<number | null>`round(avg(extract(epoch from (${orders.pickedUpAt} - ${orders.createdAt})) / 60) filter (where ${orders.pickedUpAt} >= ${dayStart}))::int`,
      })
      .from(orders)
      // Counted by when it happened today, whenever the order was created.
      .where(sql`${orders.deliveredAt} >= ${dayStart} or ${orders.pickedUpAt} >= ${dayStart}`);

    const online = drivers.filter((d) => d.online);
    return {
      at: now.toISOString(),
      kpis: {
        active: list.length,
        searching: list.filter((o) => o.stage === 'searching' && !o.readyFrom).length,
        onlineDrivers: online.length,
        freeDrivers: online.filter((d) => !d.orderId && !d.blocked).length,
        deliveredToday: today?.delivered ?? 0,
        avgPickupMinutes: today?.avgPickup ?? null,
        cashWithDrivers: drivers.reduce((sum, d) => sum + Math.max(0, d.cashOwed), 0),
      },
      alerts,
      orders: list,
      drivers,
    };
  }

  /**
   * Gives an order to a driver by hand: one still looking for a driver, or one whose
   * driver has not picked it up yet (the first driver is told it was moved).
   */
  async assign(actorId: string, orderId: string, driverId: string) {
    await this.dispatch.requireActive(driverId);
    if (!(await hasCurrentContract(this.db, driverId))) throw new ApiError('contract_needed', HttpStatus.FORBIDDEN);
    const now = new Date();
    let result: { order: OrderRow; previous: string | null };
    try {
      result = await this.db.transaction(async (tx) => {
        const [current] = await tx.select().from(orders).where(eq(orders.id, orderId)).for('update');
        if (!current) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
        if (current.status !== 'pending' && current.status !== 'assigned') throw new ApiError('wrong_step', HttpStatus.CONFLICT);
        if (current.driverId === driverId) throw new ApiError('already_assigned', HttpStatus.CONFLICT);
        const busy = await tx
          .select({ id: orders.id })
          .from(orders)
          .where(and(eq(orders.driverId, driverId), inArray(orders.status, [...ACTIVE_JOB])))
          .limit(1);
        if (busy.length) throw new ApiError('driver_has_order', HttpStatus.CONFLICT);
        const previous = current.driverId;
        const [order] = await tx
          .update(orders)
          .set({ driverId, status: 'assigned', assignedAt: now, arrivedPickupAt: null, noDriverAt: null, readyFrom: null, updatedAt: now })
          .where(eq(orders.id, orderId))
          .returning();
        await tx
          .update(orderOffers)
          .set({ status: 'withdrawn', respondedAt: now })
          .where(and(eq(orderOffers.orderId, orderId), eq(orderOffers.status, 'open')));
        // The release goes first in the timeline.
        if (previous) {
          await recordEvent(tx, orderId, 'released', actorId, { by: 'office', driverId: previous, driverName: await this.nameOf(previous) }, new Date(now.getTime() - 1));
        }
        await recordEvent(tx, orderId, 'assigned', actorId, { by: 'office', driverId, driverName: await this.nameOf(driverId) }, now);
        await tx.insert(auditLog).values({ actorId, action: 'order.assign', targetId: orderId, data: { driverId, previous } });
        return { order, previous };
      });
    } catch (e) {
      const code = (e as { code?: string; cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code;
      if (code === '23505') throw new ApiError('driver_has_order', HttpStatus.CONFLICT);
      throw e;
    }
    const { order, previous } = result;
    if (previous) this.push.unassignedByOffice(previous, order);
    this.push.assignedByOffice(driverId, order);
    this.push.seller('assigned', order, { driverName: await this.nameOf(driverId) });
    return { id: order.id, status: order.status, driverId: order.driverId };
  }

  /** Takes an order off its driver before pickup; the search for a driver starts again. */
  async unassign(actorId: string, orderId: string) {
    const now = new Date();
    const order = await this.db.transaction(async (tx) => {
      const [current] = await tx.select().from(orders).where(eq(orders.id, orderId)).for('update');
      if (!current) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
      if (current.status !== 'assigned' || !current.driverId) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
      const [moved] = await tx
        .update(orders)
        .set({ status: 'pending', driverId: null, assignedAt: null, arrivedPickupAt: null, dispatchStartedAt: now, noDriverAt: null, updatedAt: now })
        .where(eq(orders.id, orderId))
        .returning();
      await recordEvent(tx, orderId, 'released', actorId, { by: 'office', driverId: current.driverId, driverName: await this.nameOf(current.driverId) }, now);
      await tx.insert(auditLog).values({ actorId, action: 'order.unassign', targetId: orderId, data: { driverId: current.driverId } });
      return { ...moved, previous: current.driverId };
    });
    this.push.unassignedByOffice(order.previous, order);
    this.push.seller('released', order);
    return { id: order.id, status: order.status };
  }

  private async nameOf(userId: string) {
    const [u] = await this.db.select({ name: users.name }).from(users).where(eq(users.id, userId));
    return u?.name ?? null;
  }

  /** Finds orders, sellers and drivers by order code, phone number or name. */
  async search(q: string): Promise<SearchResults> {
    const text = q.trim();
    const digits = text.replace(/\D/g, '');
    const codeMatch = /^(ws-?)?\d{1,9}$/i.test(text.replace(/\s/g, '')) ? Number(digits) : null;
    const phone = normalizeLibyanPhone(text);
    // Part of a phone number: at least 4 digits, without the leading 0.
    const phonePart = digits.length >= 4 ? `%${digits.replace(/^(218|0)/, '')}%` : null;
    const name = text.length >= 2 ? `%${text.replace(/[%_\\]/g, '')}%` : null;

    const orderWhere = or(
      codeMatch ? eq(orders.number, codeMatch) : undefined,
      phone ? eq(orders.recipientPhone, phone) : phonePart ? ilike(orders.recipientPhone, phonePart) : undefined,
      name && !digits ? ilike(orders.recipientName, name) : undefined,
    );
    const foundOrders = orderWhere
      ? await this.db
          .select({ id: orders.id, number: orders.number, status: orders.status, recipientName: orders.recipientName, recipientPhone: orders.recipientPhone, createdAt: orders.createdAt })
          .from(orders)
          .where(orderWhere)
          .orderBy(sql`${orders.createdAt} desc`)
          .limit(8)
      : [];

    const userWhere = or(
      phone ? eq(users.phone, phone) : phonePart ? ilike(users.phone, phonePart) : undefined,
      name && !digits ? ilike(users.name, name) : undefined,
      name && !digits ? ilike(sellerProfiles.shopName, name) : undefined,
    );
    const people = userWhere
      ? await this.db
          .select({ id: users.id, name: users.name, phone: users.phone, role: users.role, status: users.status, shopName: sellerProfiles.shopName })
          .from(users)
          .leftJoin(sellerProfiles, eq(sellerProfiles.userId, users.id))
          .where(and(inArray(users.role, ['seller', 'driver']), userWhere))
          .limit(16)
      : [];

    return {
      orders: foundOrders.map((o) => ({ id: o.id, code: orderCode(o.number), status: o.status, recipientName: o.recipientName, recipientPhone: o.recipientPhone, createdAt: o.createdAt.toISOString() })),
      sellers: people.filter((p) => p.role === 'seller').slice(0, 6).map((p) => ({ id: p.id, name: p.name, shopName: p.shopName, phone: p.phone })),
      drivers: people.filter((p) => p.role === 'driver').slice(0, 6).map((p) => ({ id: p.id, name: p.name, phone: p.phone, status: p.status })),
    };
  }
}
