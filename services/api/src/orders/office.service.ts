import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { randomInt } from 'node:crypto';
import { z } from 'zod';
import { officeCancelSchema, officeDeliverSchema, officeEditSchema, officeFailSchema, officeReturnSchema, OrderStatus } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { auditLog, OrderRow, orders } from '../db/schema';
import type { InvitePaid } from '../money/invites';
import { FinanceService } from '../money/finance.service';
import { PricingService } from '../pricing/pricing.service';
import { PushService } from '../push/push.service';
import { recordEvent } from './events';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];

/** The key that counts wrong delivery codes; the driver is stopped after too many. */
export const codeTriesKey = (orderId: string) => `job:code-tries:${orderId}`;

/**
 * The office's tools for an order that is stuck: cancel it, finish it, send it back,
 * give it a new delivery code, or fix the recipient's details. Each needs a reason,
 * appears in the order's timeline as done by the office, and is in the audit log.
 */
@Injectable()
export class OfficeOrdersService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV_STORE) private readonly kv: KvStore,
    private readonly finance: FinanceService,
    private readonly pricing: PricingService,
    private readonly push: PushService,
  ) {}

  /** Before pickup. The fee is charged only when asked and only once a driver had accepted. */
  async cancel(actorId: string, id: string, input: z.output<typeof officeCancelSchema>) {
    const fee = input.chargeFee ? (await this.pricing.settings()).cancellationFee : 0;
    const { before, after } = await this.move(actorId, id, ['awaiting_location', 'pending', 'assigned'], 'cancel', input.reason, async (tx, o) => {
      const charged = o.status === 'assigned' && o.driverId ? fee : 0;
      const [u] = await this.update(tx, o, { status: 'cancelled', cancelledAt: new Date(), cancelReason: input.reason, cancellationFee: charged });
      await this.finance.onCancelled(tx, o, charged, actorId);
      await recordEvent(tx, o.id, 'cancelled', actorId, { by: 'office', fee: charged, reason: input.reason });
      return u;
    });
    if (before.driverId) this.push.orderCancelled(before.driverId, before, 'office');
    this.push.seller('cancelled_by_office', after, { note: input.reason });
    return after;
  }

  /** After pickup: the delivery can't happen, so the driver takes the parcel back. */
  async fail(actorId: string, id: string, input: z.output<typeof officeFailSchema>) {
    const { after } = await this.move(actorId, id, ['picked_up'], 'fail', input.reason, async (tx, o) => {
      const now = new Date();
      const [u] = await this.update(tx, o, { status: 'failed', failedAt: now, failReason: 'other', arrivedDropAt: o.arrivedDropAt ?? now });
      await recordEvent(tx, o.id, 'failed', actorId, { by: 'office', reason: 'other', note: input.reason });
      return u;
    });
    if (after.driverId) this.push.driverNotice(after.driverId, after, 'return');
    this.push.seller('failed', after, { reason: 'other' });
    return after;
  }

  /** The delivery happened but the driver couldn't finish it in the app. Money is booked as usual. */
  async deliver(actorId: string, id: string, input: z.output<typeof officeDeliverSchema>) {
    const rules = await this.finance.rules();
    let paid: InvitePaid[] = [];
    const { after } = await this.move(actorId, id, ['picked_up', 'failed'], 'deliver', input.reason, async (tx, o) => {
      const now = new Date();
      const cash = o.quote?.driverCollects ?? 0;
      const [u] = await this.update(tx, o, { status: 'delivered', deliveredAt: now, arrivedDropAt: o.arrivedDropAt ?? now, cashCollected: cash, failedAt: null, failReason: null });
      paid = (await this.finance.onDelivered(tx, u, actorId, rules)).invites;
      await recordEvent(tx, o.id, 'delivered', actorId, { by: 'office', note: input.reason, ...(cash ? { cash } : {}) });
      return u;
    });
    if (after.driverId) this.push.driverNotice(after.driverId, after, 'done');
    this.push.seller('delivered', after);
    this.push.inviteRewards(paid);
    return after;
  }

  /** The parcel is back with the seller; the return fee is booked as usual. */
  async returned(actorId: string, id: string, input: z.output<typeof officeReturnSchema>) {
    const rules = await this.finance.rules();
    const { after } = await this.move(actorId, id, ['failed'], 'return', input.reason, async (tx, o) => {
      const [u] = await this.update(tx, o, { status: 'returned', returnedAt: new Date() });
      await this.finance.onReturned(tx, u, actorId, rules);
      await recordEvent(tx, o.id, 'returned', actorId, { by: 'office', note: input.reason });
      return u;
    });
    if (after.driverId) this.push.driverNotice(after.driverId, after, 'done');
    this.push.seller('returned', after);
    return after;
  }

  /** A new 4-digit code, and the driver's wrong tries start again. The seller sends the new code. */
  async resetCode(actorId: string, id: string) {
    const o = await this.row(id);
    if (!o.deliveryCode || !['pending', 'assigned', 'picked_up'].includes(o.status)) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    const code = String(randomInt(0, 10_000)).padStart(4, '0');
    const after = await this.db.transaction(async (tx) => {
      const [u] = await this.update(tx, o, { deliveryCode: code });
      await recordEvent(tx, o.id, 'code_reset', actorId, { by: 'office' });
      await tx.insert(auditLog).values({ actorId, action: 'order.reset_code', targetId: o.id });
      return u;
    });
    await this.kv.del(codeTriesKey(o.id));
    this.push.seller('code_reset', after);
    if (after.driverId) this.push.driverNotice(after.driverId, after, 'code');
    return after;
  }

  /**
   * The recipient's name, phone, landmark, area, notes, or the drop-off pin. Before a driver
   * accepts, a new pin also sets a new price; after that the price stays as the driver accepted it.
   */
  async edit(actorId: string, id: string, input: z.output<typeof officeEditSchema>) {
    const o = await this.row(id);
    if (!['awaiting_location', 'pending', 'assigned', 'picked_up', 'failed'].includes(o.status)) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    const set: Partial<typeof orders.$inferInsert> = {};
    if (input.recipientName !== undefined) set.recipientName = input.recipientName;
    if (input.recipientPhone !== undefined) set.recipientPhone = input.recipientPhone;
    if (input.landmark !== undefined) set.dropLandmark = input.landmark || null;
    if (input.area !== undefined) set.dropArea = input.area || null;
    if (input.notes !== undefined) set.notes = input.notes || null;
    if (input.drop) {
      const ctx = await this.pricing.context();
      const zone = this.pricing.zoneAt(ctx, input.drop);
      if (!zone) throw new ApiError('outside_service_area', HttpStatus.UNPROCESSABLE_ENTITY);
      Object.assign(set, { dropLat: input.drop.lat, dropLng: input.drop.lng, dropZoneId: zone.id, locationSharedAt: o.locationSharedAt ?? new Date() });
      if (o.status === 'awaiting_location' || o.status === 'pending') {
        const q = await this.pricing.quoteForOrder(ctx, o, zone.id);
        if (!q) throw new ApiError('no_price', HttpStatus.UNPROCESSABLE_ENTITY);
        set.quote = q;
        if (o.status === 'awaiting_location') set.status = 'pending';
      }
    }
    const after = await this.db.transaction(async (tx) => {
      const [u] = await this.update(tx, o, set);
      const fields = Object.keys(input).filter((k) => k !== 'reason');
      await recordEvent(tx, o.id, 'edited', actorId, { by: 'office', fields, reason: input.reason });
      await tx.insert(auditLog).values({ actorId, action: 'order.edit', targetId: o.id, data: { fields, reason: input.reason } });
      return u;
    });
    if (after.driverId && ['assigned', 'picked_up'].includes(after.status)) this.push.driverNotice(after.driverId, after, 'edited');
    return after;
  }

  /* ---- Helpers ---- */

  private async row(id: string) {
    const o = await this.db.query.orders.findFirst({ where: eq(orders.id, id) });
    if (!o) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return o;
  }

  /** Changes the order only if it is still in the status read. */
  private async update(tx: Tx, o: OrderRow, set: Partial<typeof orders.$inferInsert>) {
    const rows = await tx
      .update(orders)
      .set({ ...set, updatedAt: new Date() })
      .where(and(eq(orders.id, o.id), eq(orders.status, o.status)))
      .returning();
    if (!rows.length) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    return rows;
  }

  private async move(
    actorId: string,
    id: string,
    from: OrderStatus[],
    action: string,
    reason: string,
    run: (tx: Tx, o: OrderRow) => Promise<OrderRow>,
  ) {
    const before = await this.row(id);
    if (!from.includes(before.status)) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    const after = await this.db.transaction(async (tx) => {
      const u = await run(tx, before);
      await tx.insert(auditLog).values({ actorId, action: `order.office_${action}`, targetId: id, data: { from: before.status, reason } });
      return u;
    });
    return { before, after };
  }
}
