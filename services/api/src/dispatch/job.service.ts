import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import {
  distanceMeters,
  deliveredSchema,
  DriverJobView,
  FAIL_REASONS_NEEDING_WAIT,
  failedSchema,
  OrderStatus,
  PhotoKind,
  pickedUpSchema,
  releaseSchema,
  QUEUED_STEP_MAX_HOURS,
  returnedSchema,
  StepMeta,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { auditLog, driverProfiles, orders, OrderRow } from '../db/schema';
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
/** A phone position older than this says nothing about where the driver is now. */
const GPS_FRESH_MS = 3 * 60_000;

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
  async arrived(driverId: string, input: StepMeta = {}): Promise<DriverJobView> {
    const job = await this.job(driverId);
    const now = doneAt(job, input);
    if (job.status === 'assigned') {
      if (!job.arrivedPickupAt) await this.step(job, driverId, { arrivedPickupAt: now }, 'arrived_pickup', { at: now, data: { ...(await this.near(driverId, job, 'pickup', input)), ...late(input) } });
    } else if (job.status === 'picked_up') {
      if (!job.arrivedDropAt) await this.step(job, driverId, { arrivedDropAt: now }, 'arrived_drop', { at: now, data: { ...(await this.near(driverId, job, 'drop', input)), ...late(input) } });
    } else {
      throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    }
    return this.view(driverId);
  }

  async pickedUp(driverId: string, input: z.output<typeof pickedUpSchema>): Promise<DriverJobView> {
    const job = await this.job(driverId, ['assigned']);
    const gps = await this.near(driverId, job, 'pickup', input);
    const now = doneAt(job, input);
    await this.step(job, driverId, { status: 'picked_up', pickedUpAt: now, arrivedPickupAt: job.arrivedPickupAt ?? now }, 'picked_up', {
      photos: { kind: 'pickup', ids: input.photoIds },
      data: { ...gps, ...late(input) },
      at: now,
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
    const gps = await this.near(driverId, job, 'drop', input);
    const now = doneAt(job, input);
    const rules = await this.finance.rules();
    await this.step(
      job,
      driverId,
      { status: 'delivered', deliveredAt: now, arrivedDropAt: job.arrivedDropAt ?? now, cashCollected: cash },
      'delivered',
      {
        photos: { kind: 'delivery', ids: input.photoIds },
        data: { ...gps, ...(cash ? { cash } : {}), ...late(input) },
        at: now,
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
    const gps = await this.near(driverId, job, 'drop', input);
    const now = doneAt(job, input);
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
      { photos: { kind: 'attempt', ids: input.photoIds }, data: { ...gps, reason: input.reason, note: input.note ?? null, ...late(input) }, at: now },
    );
    this.push.seller('failed', job, { reason: input.reason });
    return this.view(driverId);
  }

  /** The parcel is back with the seller after a failed delivery. */
  async returned(driverId: string, input: z.output<typeof returnedSchema>) {
    const job = await this.job(driverId, ['failed']);
    const gps = await this.near(driverId, job, 'pickup', input);
    const rules = await this.finance.rules();
    const now = doneAt(job, input);
    await this.step(job, driverId, { status: 'returned', returnedAt: now }, 'returned', {
      photos: { kind: 'return', ids: input.photoIds },
      data: { ...gps, ...late(input) },
      at: now,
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
    await this.dispatch.applyReleaseRule(driverId, now);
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

  /**
   * A step at a stop must happen at that stop: a recent phone position further than the set distance
   * (beyond its own accuracy) is refused. With no recent position the step goes ahead, marked unknown for the office.
   */
  private async near(driverId: string, job: OrderRow, stop: 'pickup' | 'drop', input: StepMeta = {}): Promise<Record<string, unknown>> {
    const { stopMaxMeters } = await this.dispatch.settings();
    if (!stopMaxMeters) return {};
    const to = stop === 'pickup' ? { lat: job.pickupLat, lng: job.pickupLng } : job.dropLat != null && job.dropLng != null ? { lat: job.dropLat, lng: job.dropLng } : null;
    if (!to) return {};
    // A step saved with no signal: where the phone was when the driver did it.
    const [p] = input.where
      ? [{ ...input.where, accuracy: input.where.accuracy ?? null, at: new Date() }]
      : await this.db
      .select({ lat: driverProfiles.lastLat, lng: driverProfiles.lastLng, accuracy: driverProfiles.lastAccuracy, at: driverProfiles.lastLocationAt })
      .from(driverProfiles)
      .where(eq(driverProfiles.userId, driverId));
    if (!p || p.lat == null || p.lng == null || !p.at || Date.now() - p.at.getTime() > GPS_FRESH_MS) return { gps: 'unknown' };
    const meters = Math.round(distanceMeters({ lat: p.lat, lng: p.lng }, to));
    const slack = Math.min(p.accuracy ?? 0, 200);
    if (meters - slack > stopMaxMeters) throw new ApiError('too_far_from_stop', HttpStatus.CONFLICT, { meters, max: stopMaxMeters });
    return { gpsMeters: meters };
  }

  /** Moves the order on, only if it is still in the status read; attaches the step's photos. */
  private async step(
    job: OrderRow,
    driverId: string,
    set: Partial<typeof orders.$inferInsert>,
    event: Parameters<typeof recordEvent>[2],
    extra: { photos?: { kind: PhotoKind; ids: string[] }; data?: Record<string, unknown>; after?: (tx: Tx, order: OrderRow) => Promise<void>; at?: Date } = {},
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
      await recordEvent(tx, job.id, event, driverId, extra.data, extra.at ?? now);
    });
  }
}

/**
 * When a step happened: now, or the time the phone saved it with no signal, never in the
 * future, never before the order reached this driver, at most QUEUED_STEP_MAX_HOURS back.
 */
export function doneAt(job: Pick<OrderRow, 'assignedAt'>, input: StepMeta, now = new Date()): Date {
  if (!input.doneAt) return now;
  const t = new Date(input.doneAt).getTime();
  const floor = Math.max(now.getTime() - QUEUED_STEP_MAX_HOURS * 3_600_000, job.assignedAt?.getTime() ?? 0);
  return new Date(Math.min(now.getTime(), Math.max(t, floor)));
}

/** Marks a step that reached the server later than it happened. */
const late = (input: StepMeta) => (input.doneAt ? { savedOffline: true } : {});
