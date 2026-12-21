import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, ilike, inArray, lt, or, SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  AuditEntry,
  auditQuerySchema,
  DriverPerformance,
  normalizeLibyanPhone,
  orderCode,
  ticketCode,
  PeopleStats,
  RecentOrder,
  SellerDetail,
  sellerListSchema,
  SellerRow,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { DB, Db } from '../db/database';
import { auditLog, driverProfiles, orderOffers, orders, pickupAddresses, refreshTokens, sellerProfiles, supportTickets, users } from '../db/schema';
import { ACTIVE_JOB } from '../dispatch/dispatch.service';
import { FinanceService } from '../money/finance.service';

const DAY = 24 * 3600_000;

/** Sellers and drivers as the office manages them, and the record of who changed what. */
@Injectable()
export class PeopleService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly finance: FinanceService,
  ) {}

  /* ---- Sellers ---- */

  async sellers(q: z.output<typeof sellerListSchema>): Promise<SellerRow[]> {
    const where: (SQL | undefined)[] = [eq(users.role, 'seller')];
    if (q.status) where.push(eq(users.status, q.status));
    if (q.q) {
      const phone = normalizeLibyanPhone(q.q);
      const digits = q.q.replace(/\D/g, '');
      const name = `%${q.q.replace(/[%_\\]/g, '')}%`;
      where.push(
        or(
          phone ? eq(users.phone, phone) : digits.length >= 4 ? ilike(users.phone, `%${digits.replace(/^(218|0)/, '')}%`) : undefined,
          ilike(users.name, name),
          ilike(sellerProfiles.shopName, name),
        ),
      );
    }
    const since = new Date(Date.now() - 30 * DAY);
    const rows = await this.db
      .select({
        id: users.id,
        name: users.name,
        phone: users.phone,
        status: users.status,
        createdAt: users.createdAt,
        shopName: sellerProfiles.shopName,
        sellerType: sellerProfiles.sellerType,
        deal: sellerProfiles.deal,
        orders: sql<number>`(select count(*)::int from orders o where o.seller_id = ${users.id})`,
        orders30: sql<number>`(select count(*)::int from orders o where o.seller_id = ${users.id} and o.created_at >= ${since})`,
        lastOrderAt: sql<string | null>`(select max(o.created_at) from orders o where o.seller_id = ${users.id})`,
      })
      .from(users)
      .leftJoin(sellerProfiles, eq(sellerProfiles.userId, users.id))
      .where(and(...where))
      .orderBy(sql`(select max(o.created_at) from orders o where o.seller_id = ${users.id}) desc nulls last`, desc(users.createdAt))
      .limit(300);
    return rows.map((r) => ({
      ...r,
      createdAt: r.createdAt.toISOString(),
      lastOrderAt: r.lastOrderAt ? new Date(r.lastOrderAt).toISOString() : null,
      deal: r.deal ?? null,
    }));
  }

  async seller(id: string, withMoney = true): Promise<SellerDetail> {
    const [row] = await this.db
      .select({ user: users, p: sellerProfiles })
      .from(users)
      .leftJoin(sellerProfiles, eq(sellerProfiles.userId, users.id))
      .where(and(eq(users.id, id), eq(users.role, 'seller')));
    if (!row) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    const { user, p } = row;
    const [addr] = await this.db.select({ n: sql<number>`count(*)::int` }).from(pickupAddresses).where(eq(pickupAddresses.sellerId, id));
    const recent = await this.db
      .select()
      .from(orders)
      .where(eq(orders.sellerId, id))
      .orderBy(desc(orders.createdAt))
      .limit(20);
    return {
      id: user.id,
      name: user.name,
      phone: user.phone,
      status: user.status,
      createdAt: user.createdAt.toISOString(),
      shopName: p?.shopName ?? null,
      sellerType: p?.sellerType ?? null,
      pageUrl: p?.pageUrl ?? null,
      deal: p?.deal ?? null,
      suspendedReason: user.status === 'suspended' ? await this.lastReason(id, 'seller.suspend') : null,
      addresses: addr?.n ?? 0,
      all: await this.stats(eq(orders.sellerId, id)),
      last30: await this.stats(and(eq(orders.sellerId, id), sql`${orders.createdAt} >= ${new Date(Date.now() - 30 * DAY)}`)!),
      balance: withMoney ? await this.finance.sellerBalances(id) : null,
      recent: recent.map((o) => this.recentRow(o, o.quote?.delivery ?? 0)),
      deletionRequestedAt: user.deletionRequestedAt?.toISOString() ?? null,
      deletedAt: user.deletedAt?.toISOString() ?? null,
    };
  }

  /** A suspended seller can't sign in or create orders; orders already out carry on. */
  async setSellerStatus(actorId: string, id: string, suspend: boolean, reason?: string) {
    await this.seller(id);
    await this.db.transaction(async (tx) => {
      await tx.update(users).set({ status: suspend ? 'suspended' : 'active', updatedAt: new Date() }).where(eq(users.id, id));
      if (suspend) await tx.update(refreshTokens).set({ revokedAt: new Date() }).where(and(eq(refreshTokens.userId, id), sql`${refreshTokens.revokedAt} is null`));
      await tx.insert(auditLog).values({ actorId, action: suspend ? 'seller.suspend' : 'seller.activate', targetId: id, data: suspend ? { reason } : null });
    });
    return this.seller(id);
  }

  /* ---- Drivers ---- */

  async driverPerformance(id: string): Promise<DriverPerformance> {
    const [p] = await this.db.select().from(driverProfiles).where(eq(driverProfiles.userId, id));
    if (!p) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    const since = new Date(Date.now() - 30 * DAY);
    const [job] = await this.db
      .select({ id: orders.id, number: orders.number, status: orders.status })
      .from(orders)
      .where(and(eq(orders.driverId, id), inArray(orders.status, [...ACTIVE_JOB])))
      .limit(1);
    const [offers] = await this.db
      .select({
        offers: sql<number>`count(*)::int`,
        accepted: sql<number>`count(*) filter (where ${orderOffers.status} = 'accepted')::int`,
      })
      .from(orderOffers)
      .where(and(eq(orderOffers.driverId, id), sql`${orderOffers.sentAt} >= ${since}`));
    const [released] = await this.db.execute<{ n: number }>(sql`
      select count(*)::int as n from order_events where type = 'released' and actor_id = ${id} and at >= ${since}`).then((r) => r.rows);
    // Steps the phone saved with no signal: the orders they touched, and those refused on arrival.
    const [offline] = await this.db.execute<{ later: number; refused: number }>(sql`
      select count(distinct order_id) filter (where data->>'savedOffline' = 'true')::int as later,
        count(*) filter (where type = 'step_refused')::int as refused
      from order_events where actor_id = ${id} and at >= ${since}`).then((r) => r.rows);
    const [earned] = await this.db
      .select({ n: sql<number>`coalesce(sum((${orders.quote}->>'driverShare')::int), 0)::int` })
      .from(orders)
      .where(and(eq(orders.driverId, id), eq(orders.status, 'delivered'), sql`${orders.deliveredAt} >= ${since}`));
    const recent = await this.db.select().from(orders).where(eq(orders.driverId, id)).orderBy(desc(orders.assignedAt)).limit(20);
    const last30 = await this.stats(and(eq(orders.driverId, id), sql`${orders.assignedAt} >= ${since}`)!);
    return {
      online: p.online,
      lastSeenAt: p.lastLocationAt?.toISOString() ?? null,
      currentOrder: job ? { id: job.id, code: orderCode(job.number), status: job.status } : null,
      cashOwed: p.cashOwed,
      all: await this.stats(eq(orders.driverId, id)),
      last30: { ...last30, offers: offers?.offers ?? 0, accepted: offers?.accepted ?? 0, released: released?.n ?? 0, sentLater: offline?.later ?? 0, refusedSteps: offline?.refused ?? 0, earnings: earned?.n ?? 0 },
      recent: recent.map((o) => this.recentRow(o, o.quote?.driverShare ?? 0)),
    };
  }

  /* ---- Audit log ---- */

  async audit(q: z.output<typeof auditQuerySchema>): Promise<{ entries: AuditEntry[]; next: string | null }> {
    const where: (SQL | undefined)[] = [];
    if (q.action) where.push(ilike(auditLog.action, `${q.action.replace(/[%_\\]/g, '')}%`));
    if (q.actor) where.push(eq(auditLog.actorId, q.actor));
    if (q.target) {
      // An order code, a phone number, or a raw id.
      const phone = normalizeLibyanPhone(q.target);
      const number = !phone && /^(ws-?)?\d{1,9}$/i.test(q.target) ? Number(q.target.replace(/\D/g, '')) : null;
      let id = q.target;
      if (number) id = (await this.db.select({ id: orders.id }).from(orders).where(eq(orders.number, number)))[0]?.id ?? id;
      else if (phone) id = (await this.db.select({ id: users.id }).from(users).where(eq(users.phone, phone)))[0]?.id ?? id;
      where.push(eq(auditLog.targetId, id));
    }
    if (q.before) {
      where.push(
        q.before.includes('T')
          ? lt(auditLog.createdAt, new Date(q.before))
          : sql`(${auditLog.createdAt}, ${auditLog.id}) < (select a.created_at, a.id from audit_log a where a.id = ${q.before})`,
      );
    }
    const rows = await this.db
      .select({ log: auditLog, name: users.name, phone: users.phone, role: users.role })
      .from(auditLog)
      .leftJoin(users, eq(users.id, auditLog.actorId))
      .where(where.length ? and(...where) : undefined)
      .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
      .limit(q.limit + 1);
    const page = rows.slice(0, q.limit);

    const ids = [...new Set(page.map((r) => r.log.targetId).filter((t): t is string => !!t && /^[0-9a-f-]{36}$/i.test(t)))];
    const orderRows = ids.length ? await this.db.select({ id: orders.id, number: orders.number }).from(orders).where(inArray(orders.id, ids)) : [];
    const userRows = ids.length
      ? await this.db
          .select({ id: users.id, name: users.name, phone: users.phone, role: users.role, shopName: sellerProfiles.shopName })
          .from(users)
          .leftJoin(sellerProfiles, eq(sellerProfiles.userId, users.id))
          .where(inArray(users.id, ids))
      : [];
    const ticketRows = ids.length ? await this.db.select({ id: supportTickets.id, number: supportTickets.number }).from(supportTickets).where(inArray(supportTickets.id, ids)) : [];
    const ticketById = new Map(ticketRows.map((t) => [t.id, t]));
    const orderById = new Map(orderRows.map((o) => [o.id, o]));
    const userById = new Map(userRows.map((u) => [u.id, u]));
    const target = (id: string | null): AuditEntry['target'] => {
      if (!id) return null;
      const o = orderById.get(id);
      if (o) return { kind: 'order', label: orderCode(o.number), href: `/orders/${o.id}` };
      const t = ticketById.get(id);
      if (t) return { kind: 'ticket', label: ticketCode(t.number), href: `/support/${t.id}` };
      const u = userById.get(id);
      if (!u) return null;
      const href = u.role === 'driver' ? `/drivers/${u.id}` : u.role === 'seller' ? `/sellers/${u.id}` : '/staff';
      return { kind: 'user', label: u.shopName ?? u.name ?? u.phone, href };
    };
    return {
      entries: page.map(({ log, name, phone, role }) => ({
        id: log.id,
        at: log.createdAt.toISOString(),
        action: log.action,
        actor: log.actorId && phone ? { id: log.actorId, name, phone, role: role! } : null,
        targetId: log.targetId,
        target: target(log.targetId),
        data: log.data,
      })),
      next: rows.length > q.limit ? page[page.length - 1].log.id : null,
    };
  }

  /* ---- Helpers ---- */

  private async stats(where: SQL): Promise<PeopleStats> {
    const [r] = await this.db
      .select({
        orders: sql<number>`count(*)::int`,
        delivered: sql<number>`count(*) filter (where ${orders.status} = 'delivered')::int`,
        failed: sql<number>`count(*) filter (where ${orders.failedAt} is not null)::int`,
        returned: sql<number>`count(*) filter (where ${orders.status} = 'returned')::int`,
        cancelled: sql<number>`count(*) filter (where ${orders.status} = 'cancelled')::int`,
        rating: sql<string | null>`round(avg(${orders.ratingStars}), 1)`,
        ratings: sql<number>`count(${orders.ratingStars})::int`,
        sellerRating: sql<string | null>`round(avg(${orders.sellerRatingStars}), 1)`,
        sellerRatings: sql<number>`count(${orders.sellerRatingStars})::int`,
      })
      .from(orders)
      .where(where);
    return { ...r, rating: r.rating == null ? null : Number(r.rating), sellerRating: r.sellerRating == null ? null : Number(r.sellerRating) };
  }

  private recentRow(o: typeof orders.$inferSelect, amount: number): RecentOrder {
    return {
      id: o.id,
      code: orderCode(o.number),
      status: o.status,
      createdAt: o.createdAt.toISOString(),
      recipientName: o.recipientName,
      amount,
      ratingStars: o.ratingStars,
    };
  }

  private async lastReason(targetId: string, action: string) {
    const [r] = await this.db
      .select({ data: auditLog.data })
      .from(auditLog)
      .where(and(eq(auditLog.targetId, targetId), eq(auditLog.action, action)))
      .orderBy(desc(auditLog.createdAt))
      .limit(1);
    return ((r?.data as { reason?: string } | null)?.reason ?? null) as string | null;
  }
}
