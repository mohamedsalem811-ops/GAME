import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import {
  deliveredSchema,
  DriverJobView,
  FAIL_REASONS_NEEDING_WAIT,
  failedSchema,
  OrderStatus,
  PhotoKind,
  pickedUpSchema,
  releaseSchema,
  returnedSchema,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { auditLog, orders, OrderRow } from '../db/schema';
import { recordEvent } from '../orders/events';
import { codeTriesKey } from '../orders/office.service';
import { PhotosService, STEP_PHOTO_MAX_AGE_MINUTES } from '../photos/photos.service';
import { DispatchService } from './dispatch.service';
import { PushService } from '../push/push.service';
import { TrackingService } from '../orders/tracking.service';
import { readFinanceSettings } from '../money/finance-settings';
import { FinanceService } from '../money/finance.service';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
/** Wrong codes allowed per order before the driver must call the office. */
export const MAX_CODE_TRIES = 5;

/**
 * The steps of a delivery, done by the driver who has the order:
 * arrive → photo and pick up → arrive → photo and deliver (or fail and return).
 * Every step is checked against the current status, so a step can't be skipped or repeated.
 */
@Injectable()
export class JobService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV_STORE) private readonly kv: KvStore,
    private readonly photos: PhotosService,
    private readonly dispatch: DispatchService,
    private readonly push: PushService,
    private readonly tracking: TrackingService,
    private readonly finance: FinanceService,
  ) {}

  /** Arrived at the seller (before pickup) or at the recipient (after). */
  async arrived(driverId: string): Promise<DriverJobView> {
    const job = await this.job(driverId);
    const now = new Date();
    if (job.status === 'assigned') {
      if (!job.arrivedPickupAt) await this.step(job, driverId, { arrivedPickupAt: now }, 'arrived_pickup');
    } else if (job.status === 'picked_up') {
      if (!job.arrivedDropAt) await this.step(job, driverId, { arrivedDropAt: now }, 'arrived_drop');
    } else {
      throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    }
    return this.view(driverId);
  }

  async pickedUp(driverId: string, input: z.output<typeof pickedUpSchema>): Promise<DriverJobView> {
    const job = await this.job(driverId, ['assigned']);
    const now = new Date();
    await this.step(job, driverId, { status: 'picked_up', pickedUpAt: now, arrivedPickupAt: job.arrivedPickupAt ?? now }, 'picked_up', {
      photos: { kind: 'pickup', ids: input.photoIds },
    });
    this.push.seller('picked_up', job);
    await this.tracking.sendTrackingSms(job.id);
    return this.view(driverId);
  }

  /** The driver tapped call. Calls to the recipient after arriving count towards a failed delivery. */
  async call(driverId: string, to: 'seller' | 'recipient') {
    const job = await this.job(driverId);
    await recordEvent(this.db, job.id, 'call', driverId, { to });
  }

  async delivered(driverId: string, input: z.output<typeof deliveredSchema>) {
    const job = await this.job(driverId, ['picked_up']);
    const cash = job.quote?.driverCollects ?? 0;
    if (!input.photoIds.length && (await this.dispatch.settings()).deliveryPhotoRequired) {
      throw new ApiError('invalid_photo', HttpStatus.UNPROCESSABLE_ENTITY);
    }
    if (cash > 0 && !input.cashConfirmed) throw new ApiError('cash_not_confirmed', HttpStatus.UNPROCESSABLE_ENTITY);
    if (job.paymentMethod === 'transfer' && !job.transferConfirmedAt && (await readFinanceSettings(this.db)).transferBeforeDelivery) {
      throw new ApiError('transfer_not_confirmed', HttpStatus.CONFLICT);
    }
    if (job.deliveryCode) {
      const triesKey = codeTriesKey(job.id);
      const tries = Number((await this.kv.get(triesKey)) ?? 0);
      if (tries >= MAX_CODE_TRIES) throw new ApiError('too_many_requests', HttpStatus.TOO_MANY_REQUESTS);
      if (!input.code) throw new ApiError('wrong_code', HttpStatus.UNPROCESSABLE_ENTITY);
      if (input.code !== job.deliveryCode) {
        await this.kv.incr(triesKey, 24 * 60 * 60);
        throw new ApiError('wrong_code', HttpStatus.UNPROCESSABLE_ENTITY);
      }
    }
    const now = new Date();
    const rules = await this.finance.rules();
    await this.step(
      job,
      driverId,
      { status: 'delivered', deliveredAt: now, arrivedDropAt: job.arrivedDropAt ?? now, cashCollected: cash },
      'delivered',
      {
        photos: { kind: 'delivery', ids: input.photoIds },
        data: cash ? { cash } : undefined,
        after: (tx, o) => this.finance.onDelivered(tx, o, driverId, rules),
      },
    );
    this.push.seller('delivered', job);
    return { status: 'delivered' as OrderStatus, earnings: job.quote?.driverShare ?? 0, cashCollected: cash };
  }

  /**
   * The delivery didn't happen. For no answer or a wrong address, the driver must
   * have arrived, called the recipient enough times, and waited long enough.
   */
  async failed(driverId: string, input: z.output<typeof failedSchema>): Promise<DriverJobView> {
    const job = await this.job(driverId, ['picked_up']);
    const now = new Date();
    if (FAIL_REASONS_NEEDING_WAIT.includes(input.reason)) {
      const s = await this.dispatch.settings();
      if (!job.arrivedDropAt) throw new ApiError('fail_locked', HttpStatus.CONFLICT);
      const waited = now.getTime() - job.arrivedDropAt.getTime() >= s.failWaitMinutes * 60_000;
      const calls = await this.dispatch.recipientCalls(job.id, job.arrivedDropAt);
      if (!waited || calls < s.failMinCalls) throw new ApiError('fail_locked', HttpStatus.CONFLICT);
    }
    await this.step(
      job,
      driverId,
      { status: 'failed', failedAt: now, failReason: input.reason, arrivedDropAt: job.arrivedDropAt ?? now },
      'failed',
      { photos: { kind: 'attempt', ids: input.photoIds }, data: { reason: input.reason, note: input.note ?? null } },
    );
    this.push.seller('failed', job, { reason: input.reason });
    return this.view(driverId);
  }

  /** The parcel is back with the seller after a failed delivery. */
  async returned(driverId: string, input: z.output<typeof returnedSchema>) {
    const job = await this.job(driverId, ['failed']);
    const rules = await this.finance.rules();
    await this.step(job, driverId, { status: 'returned', returnedAt: new Date() }, 'returned', {
      photos: { kind: 'return', ids: input.photoIds },
      after: (tx, o) => this.finance.onReturned(tx, o, driverId, rules),
    });
    this.push.seller('returned', job);
    return { status: 'returned' as OrderStatus };
  }

  /**
   * Gives the order back before pickup. It goes straight back to finding a driver
   * (never this one again), and the release is counted against the driver.
   */
  async release(driverId: string, input: z.output<typeof releaseSchema>) {
    const job = await this.job(driverId, ['assigned']);
    const now = new Date();
    await this.db.transaction(async (tx) => {
      const [moved] = await tx
        .update(orders)
        .set({
          status: 'pending',
          driverId: null,
          assignedAt: null,
          arrivedPickupAt: null,
          dispatchStartedAt: now,
          noDriverAt: null,
          updatedAt: now,
        })
        .where(and(eq(orders.id, job.id), eq(orders.driverId, driverId), eq(orders.status, 'assigned')))
        .returning({ id: orders.id });
      if (!moved) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
      await recordEvent(tx, job.id, 'released', driverId, { reason: input.reason, note: input.note ?? null }, now);
      await tx.insert(auditLog).values({ actorId: driverId, action: 'order.release', targetId: job.id, data: { reason: input.reason } });
    });
    this.push.seller('released', job);
  }

  /* ---- Helpers ---- */

  private async view(driverId: string) {
    return (await this.dispatch.currentJob(driverId))!;
  }

  private async job(driverId: string, statuses?: OrderStatus[]): Promise<OrderRow> {
    await this.dispatch.requireActive(driverId);
    const row = await this.db.query.orders.findFirst({
      where: and(eq(orders.driverId, driverId), inArray(orders.status, ['assigned', 'picked_up', 'failed'])),
    });
    if (!row) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (statuses && !statuses.includes(row.status)) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    return row;
  }

  /** Moves the order on, only if it is still in the status read; attaches the step's photos. */
  private async step(
    job: OrderRow,
    driverId: string,
    set: Partial<typeof orders.$inferInsert>,
    event: Parameters<typeof recordEvent>[2],
    extra: { photos?: { kind: PhotoKind; ids: string[] }; data?: Record<string, unknown>; after?: (tx: Tx, order: OrderRow) => Promise<void> } = {},
  ) {
    const now = new Date();
    await this.db.transaction(async (tx: Tx) => {
      const [moved] = await tx
        .update(orders)
        .set({ ...set, updatedAt: now })
        .where(and(eq(orders.id, job.id), eq(orders.driverId, driverId), eq(orders.status, job.status)))
        .returning();
      if (!moved) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
      // Money moves in the same transaction as the step, so a step never happens without its postings.
      if (extra.after) await extra.after(tx, moved);
      if (extra.photos) {
        await this.photos.attach(tx, job.id, driverId, extra.photos.kind, extra.photos.ids, STEP_PHOTO_MAX_AGE_MINUTES);
      }
      await recordEvent(tx, job.id, event, driverId, extra.data, now);
    });
  }
}
