import { CardsService } from '../reports/cards.service';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, eq, exists, inArray, isNull, or, sql } from 'drizzle-orm';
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
  refusedStepSchema,
  returnedSchema,
  StepMeta,
  keptSomeQuote,
  tryOutcomeSchema,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { wasSilentAt } from '../common/contact';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { auditLog, doorTips, driverProfiles, orderEvents, orderOffers, orders, OrderRow } from '../db/schema';
import { recordEvent } from '../orders/events';
import { codeTriesKey } from '../orders/office.service';
import { PhotosService, STEP_PHOTO_MAX_AGE_MINUTES } from '../photos/photos.service';
import { DispatchService } from './dispatch.service';
import { PushService } from '../push/push.service';
import { TrackingService } from '../orders/tracking.service';
import { readFinanceSettings } from '../money/finance-settings';
import type { InvitePaid } from '../money/invites';
import { FinanceService } from '../money/finance.service';
import { PlacesService } from '../orders/places.service';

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
    private readonly places: PlacesService,
    private readonly cards: CardsService,
  ) {}

  /** Arrived at the seller (before pickup) or at the recipient (after). */
  async arrived(driverId: string, input: StepMeta = {}): Promise<DriverJobView> {
    const job = await this.job(driverId);
    const t = await this.when(driverId, job, input);
    const now = t.at;
    if (job.status === 'assigned') {
      if (!job.arrivedPickupAt) await this.step(job, driverId, { arrivedPickupAt: now }, 'arrived_pickup', { at: now, data: { ...(await this.near(driverId, job, 'pickup', t)), ...t.mark } });
    } else if (job.status === 'picked_up') {
      if (!job.arrivedDropAt) await this.step(job, driverId, { arrivedDropAt: now }, 'arrived_drop', { at: now, data: { ...(await this.near(driverId, job, 'drop', t)), ...t.mark } });
    } else {
      throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    }
    return this.view(driverId);
  }

  async pickedUp(driverId: string, input: z.output<typeof pickedUpSchema>): Promise<DriverJobView> {
    const job = await this.job(driverId, ['assigned']);
    const t = await this.when(driverId, job, input);
    const gps = await this.near(driverId, job, 'pickup', t);
    const now = t.at;
    await this.step(job, driverId, { status: 'picked_up', pickedUpAt: now, arrivedPickupAt: job.arrivedPickupAt ?? now }, 'picked_up', {
      photos: { kind: 'pickup', ids: input.photoIds },
      data: { ...gps, ...t.mark },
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
    const t = await this.when(driverId, job, input);
    const gps = await this.near(driverId, job, 'drop', t);
    const now = t.at;
    const rules = await this.finance.rules();
    let bonus: Awaited<ReturnType<FinanceService['onDelivered']>> = { launch: 0, target: 0, invites: [] };
    await this.step(
      job,
      driverId,
      { status: 'delivered', deliveredAt: now, arrivedDropAt: job.arrivedDropAt ?? now, cashCollected: cash },
      'delivered',
      {
        photos: { kind: 'delivery', ids: input.photoIds },
        data: { ...gps, ...(cash ? { cash } : {}), ...t.mark },
        at: now,
        after: async (tx, o) => {
          bonus = await this.finance.onDelivered(tx, o, driverId, rules);
          // The shop now knows this phone; a drop close to a saved place verifies it.
          await this.places.onDelivered(tx, o, typeof gps.gpsMeters === 'number' ? gps.gpsMeters : undefined);
        },
      },
    );
    this.push.seller('delivered', job);
    this.push.inviteRewards(bonus.invites);
    this.cards.afterDelivery(job.sellerId, driverId);
    void this.tracking.sendDelivered(job.id);
    if (bonus.target) this.push.targetReached(driverId, rules.incentives.daily.deliveries, bonus.target);
    // A saved door: the driver may leave a tip for the next driver.
    return { status: 'delivered' as OrderStatus, earnings: job.quote?.driverShare ?? 0, bonus: bonus.launch + bonus.target, cashCollected: cash, canTip: !!job.dropPlaceId };
  }

  /** After delivering to a saved door, one short tip for the next driver. Shops never see it. */
  async doorTip(driverId: string, orderId: string, text: string) {
    const o = await this.db.query.orders.findFirst({ where: and(eq(orders.id, orderId), eq(orders.driverId, driverId)) });
    if (!o || !o.dropPlaceId) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (o.status !== 'delivered' || !o.deliveredAt || Date.now() - o.deliveredAt.getTime() > 24 * 3600_000) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    const [already] = await this.db.select({ id: doorTips.id }).from(doorTips).where(eq(doorTips.orderId, orderId));
    if (already) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    return this.places.addTip(o.dropPlaceId, driverId, orderId, text);
  }

  /**
   * The delivery didn't happen. For no answer or a wrong address, the driver must
   * have arrived, called the recipient enough times, and waited long enough.
   */
  async failed(driverId: string, input: z.output<typeof failedSchema>): Promise<DriverJobView> {
    const job = await this.job(driverId, ['picked_up']);
    const t = await this.when(driverId, job, input);
    const gps = await this.near(driverId, job, 'drop', t);
    const now = t.at;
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
      { photos: { kind: 'attempt', ids: input.photoIds }, data: { ...gps, reason: input.reason, note: input.note ?? null, ...t.mark }, at: now },
    );
    this.push.seller('failed', job, { reason: input.reason });
    return this.view(driverId);
  }

  /** The parcel is back with the seller after a failed delivery, or the pieces a customer did not keep. */
  async returned(driverId: string, input: z.output<typeof returnedSchema>) {
    const job = await this.job(driverId, ['failed']);
    const t = await this.when(driverId, job, input);
    const gps = await this.near(driverId, job, 'pickup', t);
    const rules = await this.finance.rules();
    const now = t.at;
    // Kept some: the order was paid as delivered at the door; only the pieces come back, with no return fee.
    const keptSome = job.tryOutcome === 'kept_some';
    const status: OrderStatus = keptSome ? 'delivered' : 'returned';
    await this.step(job, driverId, { status, returnedAt: now }, 'returned', {
      photos: { kind: 'return', ids: input.photoIds },
      data: { ...gps, ...t.mark, ...(keptSome ? { piecesBack: job.tryPiecesBack } : {}) },
      at: now,
      after: keptSome ? undefined : (tx, o) => this.finance.onReturned(tx, o, driverId, rules),
    });
    this.push.seller('returned', job);
    if (keptSome) this.cards.afterDelivery(job.sellerId, driverId);
    return { status };
  }

  /** At the door, with try-on allowed: the driver starts the paid wait. */
  async tryStart(driverId: string): Promise<DriverJobView> {
    const job = await this.job(driverId, ['picked_up']);
    if (!job.tryMinutes || !job.arrivedDropAt || job.tryStartedAt) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    const now = new Date();
    const [moved] = await this.db
      .update(orders)
      .set({ tryStartedAt: now, updatedAt: now })
      .where(and(eq(orders.id, job.id), eq(orders.driverId, driverId), isNull(orders.tryStartedAt)))
      .returning({ id: orders.id });
    if (!moved) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    await recordEvent(this.db, job.id, 'try_started', driverId, { minutes: job.tryMinutes }, now);
    void this.tracking.sendTryStarted(job);
    return this.view(driverId);
  }

  /**
   * How trying on ended. Kept all: the driver then delivers as usual. Kept nothing: today's failed
   * delivery and return, with the try fee charged. Kept some: paid as delivered now, with the
   * cash taken; the job carries on as a return of the pieces.
   */
  async tryEnd(driverId: string, input: z.output<typeof tryOutcomeSchema>): Promise<DriverJobView> {
    const job = await this.job(driverId, ['picked_up']);
    if (!job.tryStartedAt || job.tryOutcome) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    const now = new Date();
    const data = { outcome: input.outcome, note: input.note ?? null };
    if (input.outcome === 'kept_all') {
      await this.db.update(orders).set({ tryOutcome: 'kept_all', updatedAt: now }).where(and(eq(orders.id, job.id), isNull(orders.tryOutcome)));
      await recordEvent(this.db, job.id, 'try_outcome', driverId, data, now);
      return this.view(driverId);
    }
    if (input.outcome === 'kept_none') {
      await this.step(job, driverId, { status: 'failed', failedAt: now, failReason: 'refused', tryOutcome: 'kept_none' }, 'try_outcome', { data, at: now });
      this.push.seller('failed', job, { reason: 'refused' });
      return this.view(driverId);
    }
    const q = job.quote ? keptSomeQuote(job.quote, input.collected!, job.feePayer) : null;
    if (!q) throw new ApiError('invalid_input', HttpStatus.UNPROCESSABLE_ENTITY);
    const rules = await this.finance.rules();
    let paid: InvitePaid[] = [];
    await this.step(
      job,
      driverId,
      {
        status: 'failed',
        failedAt: now,
        deliveredAt: now,
        quote: q,
        cashCollected: input.collected!,
        tryOutcome: 'kept_some',
        tryPiecesBack: input.piecesBack ?? 1,
      },
      'try_outcome',
      {
        photos: { kind: 'return', ids: input.photoIds },
        data: { ...data, collected: input.collected, piecesBack: input.piecesBack ?? 1 },
        at: now,
        after: async (tx, o) => {
          paid = (await this.finance.onDelivered(tx, o, driverId, rules)).invites;
        },
      },
    );
    this.push.seller('kept_some', job);
    this.push.inviteRewards(paid);
    return this.view(driverId);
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
      if (input.photoIds.length) {
        await this.photos.attach(tx, job.id, driverId, 'pickup', input.photoIds, new Date(now.getTime() - STEP_PHOTO_MAX_AGE_MINUTES * 60_000));
      }
      await recordEvent(tx, job.id, 'released', driverId, { reason: input.reason, note: input.note ?? null }, now);
      await tx.insert(auditLog).values({ actorId: driverId, action: 'order.release', targetId: job.id, data: { reason: input.reason } });
    });
    this.push.seller(input.reason === 'bad_packaging' ? 'bad_packaging' : 'released', job);
    await this.dispatch.applyReleaseRule(driverId, now);
  }

  /** Records, on the order, a step the phone saved with no signal that was refused on arrival. */
  async reportRefused(driverId: string, input: z.output<typeof refusedStepSchema>) {
    if ((await this.kv.incr(`refused-steps:${driverId}`, 3600)) > 30) throw new ApiError('too_many_requests', HttpStatus.TOO_MANY_REQUESTS);
    // Only an order this driver had: theirs now, offered to them, or one they worked on.
    const [o] = await this.db
      .select({ id: orders.id })
      .from(orders)
      .where(
        and(
          eq(orders.id, input.orderId),
          or(
            eq(orders.driverId, driverId),
            exists(this.db.select({ x: sql`1` }).from(orderOffers).where(and(eq(orderOffers.orderId, orders.id), eq(orderOffers.driverId, driverId)))),
            exists(this.db.select({ x: sql`1` }).from(orderEvents).where(and(eq(orderEvents.orderId, orders.id), eq(orderEvents.actorId, driverId)))),
          ),
        ),
      );
    if (!o) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    await recordEvent(this.db, o.id, 'step_refused', driverId, { step: input.step, code: input.code, ...(input.doneAt ? { doneAt: input.doneAt } : {}) });
  }

  /* ---- Helpers ---- */

  /**
   * When a step happened, and where. A step saved on the phone keeps its own time and place only
   * if the server heard nothing from the phone at that time; otherwise it counts as done now, at the
   * last position the server has. Either way it is marked, for the office.
   */
  private async when(driverId: string, job: OrderRow, input: StepMeta): Promise<StepTime> {
    if (!input.doneAt) return { at: new Date(), mark: {} };
    const now = new Date();
    const at = doneAt(job, input, now);
    const kept = now.getTime() - at.getTime() <= CLOSE_ENOUGH_MS || (await wasSilentAt(this.kv, driverId, at));
    return kept
      ? { at, where: input.where, mark: { savedOffline: true, offlineTime: 'kept' } }
      : { at: now, mark: { savedOffline: true, offlineTime: 'server' } };
  }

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
  private async near(driverId: string, job: OrderRow, stop: 'pickup' | 'drop', t: StepTime): Promise<Record<string, unknown>> {
    const { stopMaxMeters } = await this.dispatch.settings();
    // With no distance rule, the distance is still worked out at the door (it verifies a saved place).
    if (!stopMaxMeters && (stop === 'pickup' || !job.dropPlaceId)) return {};
    const to = stop === 'pickup' ? { lat: job.pickupLat, lng: job.pickupLng } : job.dropLat != null && job.dropLng != null ? { lat: job.dropLat, lng: job.dropLng } : null;
    if (!to) return {};
    // A step saved with no signal, at a time the server could not hear the phone: where the phone was then.
    const [p] = t.where
      ? [{ ...t.where, accuracy: t.where.accuracy ?? null, at: new Date() }]
      : await this.db
      .select({ lat: driverProfiles.lastLat, lng: driverProfiles.lastLng, accuracy: driverProfiles.lastAccuracy, at: driverProfiles.lastLocationAt })
      .from(driverProfiles)
      .where(eq(driverProfiles.userId, driverId));
    if (!p || p.lat == null || p.lng == null || !p.at || Date.now() - p.at.getTime() > GPS_FRESH_MS) return { gps: 'unknown' };
    const meters = Math.round(distanceMeters({ lat: p.lat, lng: p.lng }, to));
    const slack = Math.min(p.accuracy ?? 0, 200);
    if (stopMaxMeters && meters - slack > stopMaxMeters) throw new ApiError('too_far_from_stop', HttpStatus.CONFLICT, { meters, max: stopMaxMeters });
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
        // Taken at the step: no older than the set minutes before it, even when the step reaches us later.
        const takenAfter = new Date((extra.at ?? now).getTime() - STEP_PHOTO_MAX_AGE_MINUTES * 60_000);
        await this.photos.attach(tx, job.id, driverId, extra.photos.kind, extra.photos.ids, takenAfter);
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

/** A saved time this close to now is taken as it is: no gap in contact needed. */
const CLOSE_ENOUGH_MS = 2 * 60_000;

/** When and where a step happened, and how the office sees it in the timeline. */
interface StepTime {
  at: Date;
  where?: StepMeta['where'];
  mark: Record<string, unknown>;
}
