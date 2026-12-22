import { HttpStatus, Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { and, eq, inArray, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import {
  DEFAULT_DISPATCH_SETTINGS,
  DispatchSettings,
  dispatchSettingsSchema,
  distanceMeters,
  DriverJobView,
  DriverLocationInput,
  LOCATION_FRESH_SECONDS,
  orderCode,
  OfferView,
  documentExpiry,
  DOCS_NEEDED_TO_DRIVE,
  RELEASE_REASONS_NOT_COUNTED,
} from '@wasly/shared';
import { APP_CONFIG, AppConfig } from '../config';
import { ApiError } from '../common/api-error';
import { tripoliToday } from '../common/tripoli-day';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, driverProfiles, orderEvents, orderOffers, orders, OrderRow, photos, pickupAddresses, sellerProfiles, users, zones } from '../db/schema';
import { recordEvent } from '../orders/events';
import { PhotosService } from '../photos/photos.service';
import { PushService } from '../push/push.service';
import { ChatService } from '../orders/chat.service';
import { TrackingService } from '../orders/tracking.service';
import { FeaturesService } from '../features/features.service';
import { practiceNeeded } from '../drivers/practice';
import { PlacesService } from '../orders/places.service';
import { VoiceService } from '../voice/voice.service';
import { readFinanceSettings } from '../money/finance-settings';
import { currentContractVersion, hasCurrentContract } from '../drivers/drivers.service';

export const DISPATCH_KEY = 'dispatch';
const TICK_MS = 3000;
/** A tap that lands just as the timer ends still counts. */
const ACCEPT_GRACE_MS = 2000;
export const ACTIVE_JOB = ['assigned', 'picked_up', 'failed'] as const;

/**
 * Finds drivers for orders. Every few seconds, each order still looking for a driver
 * is offered to the nearest free drivers who are online with the right vehicle.
 * The search radius grows with time; the first driver to accept gets the order.
 */
@Injectable()
export class DispatchService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(DispatchService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV_STORE) private readonly kv: KvStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly photos: PhotosService,
    private readonly push: PushService,
    private readonly chat: ChatService,
    private readonly tracking: TrackingService,
    private readonly features: FeaturesService,
    private readonly voice: VoiceService,
    private readonly places: PlacesService,
  ) {}

  onModuleInit() {
    // Tests run the rounds by hand.
    if (this.config.NODE_ENV === 'test') return;
    this.timer = setInterval(() => {
      this.tickLocked().catch((e) => this.log.error(`dispatch round failed: ${e}`));
    }, TICK_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /* ---- Settings, changed by the super admin ---- */

  async settings(): Promise<DispatchSettings> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, DISPATCH_KEY) });
    const parsed = dispatchSettingsSchema.safeParse({ ...DEFAULT_DISPATCH_SETTINGS, ...((row?.value as object) ?? {}) });
    return parsed.success ? parsed.data : DEFAULT_DISPATCH_SETTINGS;
  }

  async updateSettings(actorId: string, value: DispatchSettings): Promise<DispatchSettings> {
    if (value.maxRadiusKm < value.startRadiusKm) value = { ...value, maxRadiusKm: value.startRadiusKm };
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: DISPATCH_KEY, value, updatedBy: actorId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actorId, updatedAt: new Date() } });
      await tx.insert(auditLog).values({ actorId, action: 'settings.dispatch', data: value });
    });
    return value;
  }

  /* ---- The driver's side ---- */

  async setOnline(driverId: string, online: boolean) {
    await this.requireActive(driverId);
    // A new contract version: signed at the office before any more work.
    if (online && !(await hasCurrentContract(this.db, driverId))) throw new ApiError('contract_needed', HttpStatus.FORBIDDEN);
    if (online) {
      const p = await this.db.query.driverProfiles.findFirst({ where: eq(driverProfiles.userId, driverId) });
      if (p?.pausedUntil && p.pausedUntil > new Date()) throw new ApiError('driver_paused', HttpStatus.FORBIDDEN, { until: p.pausedUntil.toISOString() });
      const ended = p ? documentExpiry(p, tripoliToday()).filter((e) => e.daysLeft < 0 && DOCS_NEEDED_TO_DRIVE.includes(e.doc)) : [];
      if (await practiceNeeded(this.db, this.features, driverId)) throw new ApiError('practice_needed', HttpStatus.FORBIDDEN);
      if (ended.length) throw new ApiError('document_expired', HttpStatus.FORBIDDEN, { documents: ended.map((e) => e.doc) });
    }
    await this.db
      .update(driverProfiles)
      .set({ online, onlineSince: online ? new Date() : null, updatedAt: new Date() })
      .where(eq(driverProfiles.userId, driverId));
    if (!online) {
      // Offers waiting for this driver go to the next one straight away.
      await this.db
        .update(orderOffers)
        .set({ status: 'withdrawn', respondedAt: new Date() })
        .where(and(eq(orderOffers.driverId, driverId), eq(orderOffers.status, 'open')));
    }
    return { online };
  }

  async updateLocation(driverId: string, loc: DriverLocationInput) {
    await this.requireActive(driverId);
    await this.db
      .update(driverProfiles)
      .set({ lastLat: loc.lat, lastLng: loc.lng, lastAccuracy: loc.accuracy ?? null, lastLocationAt: new Date() })
      .where(eq(driverProfiles.userId, driverId));
  }

  /** The offer waiting for this driver, if any. */
  async currentOffer(driverId: string): Promise<OfferView | null> {
    const [row] = await this.db
      .select({ offer: orderOffers, order: orders })
      .from(orderOffers)
      .innerJoin(orders, eq(orders.id, orderOffers.orderId))
      .where(
        and(
          eq(orderOffers.driverId, driverId),
          eq(orderOffers.status, 'open'),
          sql`${orderOffers.expiresAt} > now()`,
          eq(orders.status, 'pending'),
          isNull(orders.driverId),
        ),
      )
      .limit(1);
    if (!row) return null;
    const { offer, order } = row;
    const settings = await this.settings();
    const names = await this.zoneNames([order.pickupZoneId, order.dropZoneId]);
    const photo = (await this.photos.forOrders([order.id])).get(order.id)?.[0] ?? null;
    return {
      id: offer.id,
      orderId: order.id,
      code: orderCode(order.number),
      expiresAt: offer.expiresAt.toISOString(),
      secondsLeft: Math.max(0, Math.round((offer.expiresAt.getTime() - Date.now()) / 1000)),
      totalSeconds: settings.offerSeconds,
      earnings: order.quote?.driverShare ?? 0,
      cashToCollect: order.quote?.driverCollects ?? 0,
      toPickupMeters: offer.distanceMeters,
      tripMeters:
        order.dropLat != null && order.dropLng != null
          ? Math.round(distanceMeters({ lat: order.pickupLat, lng: order.pickupLng }, { lat: order.dropLat, lng: order.dropLng }))
          : null,
      pickupZone: names.get(order.pickupZoneId) ?? null,
      dropZone: order.dropZoneId ? (names.get(order.dropZoneId) ?? null) : null,
      pickupAt: { lat: order.pickupLat, lng: order.pickupLng },
      dropNear: order.dropLat != null && order.dropLng != null ? { lat: roughly(order.dropLat), lng: roughly(order.dropLng) } : null,
      vehicle: order.vehicle,
      parcel: { size: order.parcelSize, pieces: order.pieces, weightKg: order.weightKg },
      photoUrl: photo?.url ?? null,
      handling: order.handling,
      window: order.windowKind && order.windowStart && order.windowEnd ? { kind: order.windowKind, start: order.windowStart.toISOString(), end: order.windowEnd.toISOString() } : null,
    };
  }

  /**
   * The first driver to accept gets the order. The order only moves if it is still
   * waiting and has no driver, so when two drivers accept at once exactly one wins.
   */
  async accept(driverId: string, offerId: string): Promise<DriverJobView> {
    await this.requireActive(driverId);
    if (await this.jobRow(driverId)) throw new ApiError('driver_busy', HttpStatus.CONFLICT);
    let won: OrderRow | undefined;
    try {
      won = await this.db.transaction(async (tx) => {
        const mine = and(eq(orderOffers.id, offerId), eq(orderOffers.driverId, driverId));
        const [found] = await tx.select({ orderId: orderOffers.orderId }).from(orderOffers).where(mine);
        if (!found) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
        // Lock the order first: drivers accepting it at once queue here, one after another.
        await tx.select({ id: orders.id }).from(orders).where(eq(orders.id, found.orderId)).for('update');
        const [offer] = await tx.select().from(orderOffers).where(mine).for('update');
        if (offer.status !== 'open' || offer.expiresAt.getTime() + ACCEPT_GRACE_MS < Date.now()) {
          throw new ApiError('offer_gone', HttpStatus.CONFLICT);
        }
        const now = new Date();
        const [order] = await tx
          .update(orders)
          .set({ driverId, status: 'assigned', assignedAt: now, noDriverAt: null, updatedAt: now })
          .where(and(eq(orders.id, offer.orderId), eq(orders.status, 'pending'), isNull(orders.driverId)))
          .returning();
        if (!order) return undefined;
        await tx.update(orderOffers).set({ status: 'accepted', respondedAt: now }).where(eq(orderOffers.id, offer.id));
        await tx
          .update(orderOffers)
          .set({ status: 'taken', respondedAt: now })
          .where(and(eq(orderOffers.orderId, offer.orderId), eq(orderOffers.status, 'open')));
        await tx.insert(auditLog).values({ actorId: driverId, action: 'order.accept', targetId: order.id });
        await recordEvent(tx, order.id, 'assigned', driverId, { round: offer.round }, now);
        return order;
      });
    } catch (e) {
      // The one-order-per-driver index caught a race between two of this driver's taps.
      const code = (e as { code?: string; cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code;
      if (code === '23505') throw new ApiError('driver_busy', HttpStatus.CONFLICT);
      throw e;
    }
    if (!won) {
      await this.db
        .update(orderOffers)
        .set({ status: 'taken', respondedAt: new Date() })
        .where(and(eq(orderOffers.id, offerId), eq(orderOffers.status, 'open')));
      throw new ApiError('offer_gone', HttpStatus.CONFLICT);
    }
    const [me] = await this.db.select({ name: users.name }).from(users).where(eq(users.id, driverId));
    this.push.seller('assigned', won, { driverName: me?.name });
    return (await this.currentJob(driverId))!;
  }

  async reject(driverId: string, offerId: string) {
    await this.db
      .update(orderOffers)
      .set({ status: 'rejected', respondedAt: new Date() })
      .where(and(eq(orderOffers.id, offerId), eq(orderOffers.driverId, driverId), eq(orderOffers.status, 'open')));
  }

  /** The order this driver is working on, with full addresses and phone numbers. */
  async currentJob(driverId: string): Promise<DriverJobView | null> {
    const order = await this.jobRow(driverId);
    if (!order) return null;
    const [seller] = await this.db
      .select({ name: users.name, phone: users.phone, shopName: sellerProfiles.shopName })
      .from(users)
      .leftJoin(sellerProfiles, eq(sellerProfiles.userId, users.id))
      .where(eq(users.id, order.sellerId));
    const names = await this.zoneNames([order.pickupZoneId, order.dropZoneId]);
    const photos = (await this.photos.forOrders([order.id])).get(order.id) ?? [];
    const s = await this.settings();
    const iso = (d: Date | null) => d?.toISOString() ?? null;
    return {
      orderId: order.id,
      code: orderCode(order.number),
      status: order.status as DriverJobView['status'],
      assignedAt: order.assignedAt!.toISOString(),
      arrivedPickupAt: iso(order.arrivedPickupAt),
      pickedUpAt: iso(order.pickedUpAt),
      arrivedDropAt: iso(order.arrivedDropAt),
      failedAt: iso(order.failedAt),
      recipientCalls: await this.recipientCalls(order.id, order.arrivedDropAt),
      needsCode: !!order.deliveryCode,
      failRules: { minCalls: s.failMinCalls, waitMinutes: s.failWaitMinutes },
      deliveryPhotoRequired: s.deliveryPhotoRequired,
      unread: await this.chat.unread(order.id, 'driver'),
      pickup: {
        lat: order.pickupLat,
        lng: order.pickupLng,
        details: order.pickupDetails,
        zone: names.get(order.pickupZoneId) ?? null,
        label: order.pickupLabel,
        note: order.pickupNote,
        phone: order.pickupPhone,
        ...(await this.pickupPlace(order.pickupAddressId)),
      },
      seller: { name: seller?.name ?? null, shopName: seller?.shopName ?? null, phone: seller?.phone ?? '' },
      drop: {
        lat: order.dropLat,
        lng: order.dropLng,
        details: order.dropDetails,
        landmark: order.dropLandmark,
        area: order.dropArea,
        zone: order.dropZoneId ? (names.get(order.dropZoneId) ?? null) : null,
        door: await this.door(order.dropPlaceId),
      },
      recipient: { name: order.recipientName, phone: order.recipientPhone },
      earnings: order.quote?.driverShare ?? 0,
      cashToCollect: order.quote?.driverCollects ?? 0,
      transfer:
        order.paymentMethod === 'transfer' && order.quote
          ? { amount: order.quote.recipientPays, confirmed: !!order.transferConfirmedAt, mustConfirm: (await readFinanceSettings(this.db)).transferBeforeDelivery }
          : null,
      parcel: { size: order.parcelSize, pieces: order.pieces, weightKg: order.weightKg, description: order.description },
      notes: order.notes,
      noteVoice: order.noteVoiceKey && order.noteVoiceSeconds ? this.voice.view(order.noteVoiceKey, order.noteVoiceSeconds) : null,
      photos: photos.map((p) => ({ id: p.id, kind: p.kind, url: p.url })),
      handling: order.handling,
      window: order.windowKind && order.windowStart && order.windowEnd ? { kind: order.windowKind, start: order.windowStart.toISOString(), end: order.windowEnd.toISOString() } : null,
      tryAtDoor: order.tryMinutes ? { minutes: order.tryMinutes, startedAt: order.tryStartedAt?.toISOString() ?? null, outcome: order.tryOutcome } : null,
    };
  }

  /** The saved door and the last drivers' tips; only the driver on the job sees them, never the shop. */
  private async door(placeId: string | null) {
    if (!placeId) return null;
    const [p] = await this.places.byIds([placeId]);
    if (!p) return null;
    return { placeId: p.id, name: p.name, verified: !!p.verifiedAt, tips: await this.places.tips(p.id) };
  }

  /** The building and storefront photo of the saved address an order left from, as they are now. */
  private async pickupPlace(addressId: string | null): Promise<{ building: string | null; storefrontUrl: string | null }> {
    if (!addressId) return { building: null, storefrontUrl: null };
    const a = await this.db.query.pickupAddresses.findFirst({ where: eq(pickupAddresses.id, addressId), columns: { building: true, storefrontPhotoId: true } });
    if (!a) return { building: null, storefrontUrl: null };
    const photo = a.storefrontPhotoId ? await this.db.query.photos.findFirst({ where: eq(photos.id, a.storefrontPhotoId) }) : null;
    return { building: a.building, storefrontUrl: photo ? this.photos.view(photo).url : null };
  }

  /** Calls to the recipient since the driver arrived at the drop-off. */
  async recipientCalls(orderId: string, since: Date | null): Promise<number> {
    if (!since) return 0;
    const [r] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(orderEvents)
      .where(
        and(
          eq(orderEvents.orderId, orderId),
          eq(orderEvents.type, 'call'),
          sql`${orderEvents.data}->>'to' = 'recipient'`,
          sql`${orderEvents.at} >= ${since}`,
        ),
      );
    return r?.n ?? 0;
  }

  /** Online state for the driver's home screen. */
  async state(driverId: string) {
    const p = await this.db.query.driverProfiles.findFirst({ where: eq(driverProfiles.userId, driverId) });
    const contractNeeded = !(await hasCurrentContract(this.db, driverId));
    // A new contract came out while they were online: take them offline so the app shows why.
    if (contractNeeded && p?.online) {
      await this.db.update(driverProfiles).set({ online: false }).where(eq(driverProfiles.userId, driverId));
      return { online: false, contractNeeded, pausedUntil: null, documents: [], practiceNeeded: false };
    }
    const pausedUntil = p?.pausedUntil && p.pausedUntil > new Date() ? p.pausedUntil.toISOString() : null;
    // Documents ending soon, so the driver renews them in time.
    const documents = p ? documentExpiry(p, tripoliToday()) : [];
    return { online: p?.online ?? false, contractNeeded, pausedUntil, documents, practiceNeeded: !p?.online && (await practiceNeeded(this.db, this.features, driverId)) };
  }

  /**
   * The give-back rule, after each give-back: too many within the window pauses the driver,
   * offline at once, until the pause ends or the office lifts it. Returns the end of the pause.
   */
  async applyReleaseRule(driverId: string, now = new Date()): Promise<Date | null> {
    const s = await this.settings();
    if (s.releaseLimit <= 0) return null;
    const p = await this.db.query.driverProfiles.findFirst({ where: eq(driverProfiles.userId, driverId) });
    if (!p) return null;
    const since = new Date(Math.max(now.getTime() - s.releaseWindowDays * 86_400_000, p.pausedAt?.getTime() ?? 0));
    const [r] = await this.db
      .select({ n: sql<number>`count(*)::int` })
      .from(orderEvents)
      .where(
        and(
          eq(orderEvents.type, 'released'),
          eq(orderEvents.actorId, driverId),
          sql`${orderEvents.at} > ${since}`,
          sql`coalesce(${orderEvents.data}->>'reason', '') not in (${sql.join(RELEASE_REASONS_NOT_COUNTED.map((r) => sql`${r}`), sql`, `)})`,
        ),
      );
    const n = r?.n ?? 0;
    if (n < s.releaseLimit) return null;
    const until = new Date(now.getTime() + s.releasePauseHours * 3_600_000);
    await this.db.transaction(async (tx) => {
      await tx.update(driverProfiles).set({ pausedUntil: until, pausedAt: now, online: false, onlineSince: null, updatedAt: now }).where(eq(driverProfiles.userId, driverId));
      await tx.update(orderOffers).set({ status: 'withdrawn', respondedAt: now }).where(and(eq(orderOffers.driverId, driverId), eq(orderOffers.status, 'open')));
      await tx.insert(auditLog).values({ actorId: null, action: 'driver.auto_pause', targetId: driverId, data: { releases: n, until: until.toISOString() } });
    });
    this.push.driverPaused(driverId, until);
    return until;
  }

  /* ---- Rounds ---- */

  /** One round at a time across all API servers. */
  private async tickLocked() {
    if ((await this.kv.incr('dispatch:lock', Math.ceil(TICK_MS / 1000))) > 1) return;
    try {
      await this.tick();
    } finally {
      await this.kv.del('dispatch:lock');
    }
  }

  /** Closes finished offers, then offers each waiting order to the next drivers. Returns offers sent. */
  async tick(now = new Date()): Promise<number> {
    await this.db
      .update(orderOffers)
      .set({ status: 'expired', respondedAt: now })
      .where(and(eq(orderOffers.status, 'open'), lt(orderOffers.expiresAt, now)));
    // Orders cancelled or taken while their offers were open.
    await this.db.execute(sql`
      update order_offers f set status = 'withdrawn', responded_at = ${now}
      from orders o
      where f.order_id = o.id and f.status = 'open' and (o.status <> 'pending' or o.driver_id is not null)`);

    const settings = await this.settings();
    await this.expirePinWaits(settings, now);
    await this.tracking.sendPinReminders(settings.pinReminderMinutes, now).catch((e) => this.log.warn(`pin reminders failed: ${e}`));
    await this.releaseHeld(now);
    const waiting = await this.db
      .select()
      .from(orders)
      .where(
        and(
          eq(orders.status, 'pending'),
          isNull(orders.driverId),
          isNull(orders.readyFrom),
          sql`not exists (select 1 from order_offers f where f.order_id = ${orders.id} and f.status = 'open')`,
        ),
      )
      .orderBy(orders.createdAt)
      .limit(2000);

    if (!waiting.length) return 0;

    // Everyone who could take an order now, read once per round. Drivers holding too much cash,
    // or holding it too long, get no offers until they settle.
    const money = await readFinanceSettings(this.db);
    const contractVersion = await currentContractVersion(this.db);
    const free = await this.db.execute<{
      id: string;
      lat: number;
      lng: number;
      vehicle: string;
    }>(sql`
      select dp.user_id as id, dp.last_lat as lat, dp.last_lng as lng, dp.vehicle_type as vehicle
      from driver_profiles dp
      join users u on u.id = dp.user_id
      where dp.online and u.role = 'driver' and u.status = 'active'
        and dp.last_lat is not null and dp.last_lng is not null
        and dp.last_location_at > ${new Date(now.getTime() - LOCATION_FRESH_SECONDS * 1000)}
        and dp.cash_owed <= ${money.driverCashLimit}
        and not (dp.cash_owed > 0 and dp.cash_owed_since < ${new Date(now.getTime() - money.settlementHours * 3600_000)})
        and exists (select 1 from driver_contracts c where c.driver_id = dp.user_id and c.version = ${contractVersion})
        and not exists (select 1 from orders j where j.driver_id = dp.user_id and j.status in ('assigned', 'picked_up', 'failed'))
        and not exists (select 1 from order_offers f where f.driver_id = dp.user_id and f.status = 'open')`);
    // Who already had each order: not again since its search (re)started; one who gave it back, never again.
    const past = await this.db
      .select({
        orderId: orderOffers.orderId,
        driverId: orderOffers.driverId,
        sentAt: orderOffers.sentAt,
        status: orderOffers.status,
      })
      .from(orderOffers)
      .where(
        inArray(
          orderOffers.orderId,
          waiting.map((o) => o.id),
        ),
      );
    const hadIt = new Map<string, typeof past>();
    for (const f of past) hadIt.set(f.orderId, [...(hadIt.get(f.orderId) ?? []), f]);

    // Oldest orders first; a driver gets at most one offer at a time.
    const taken = new Set<string>();
    const plans = waiting.map((order) => {
      const started = order.dispatchStartedAt ?? now;
      const elapsed = Math.max(0, now.getTime() - started.getTime());
      const steps = Math.floor(elapsed / (settings.offerSeconds * 1000));
      const radiusM = Math.min(settings.startRadiusKm + settings.radiusStepKm * steps, settings.maxRadiusKm) * 1000;
      // Motorbike orders reach car drivers too, once motorbikes alone have had their minutes.
      const carsToo = order.vehicle === 'motorbike' && settings.carsTakeMotorbikeOrders && elapsed >= settings.bikeOnlyMinutes * 60_000;
      const skip = new Set((hadIt.get(order.id) ?? []).filter((f) => f.sentAt >= started || f.status === 'accepted').map((f) => f.driverId));
      const pickup = { lat: order.pickupLat, lng: order.pickupLng };
      const picks = free.rows
        .filter((d) => !taken.has(d.id) && !skip.has(d.id) && (d.vehicle === order.vehicle || (carsToo && d.vehicle === 'car')))
        .map((d) => ({ id: d.id, dist: Math.round(distanceMeters(pickup, d)) }))
        .filter((d) => d.dist <= radiusM)
        .sort((x, y) => x.dist - y.dist)
        .slice(0, settings.driversPerRound);
      for (const d of picks) taken.add(d.id);
      return { order, started, elapsed, picks };
    });

    // All offers in one write. Another server racing this round loses quietly on the one-open-offer rule.
    const expiresAt = new Date(now.getTime() + settings.offerSeconds * 1000);
    const rows = plans.flatMap((p) =>
      p.picks.map((d) => ({
        orderId: p.order.id,
        driverId: d.id,
        round: p.order.dispatchRound + 1,
        distanceMeters: d.dist,
        sentAt: now,
        expiresAt,
      })),
    );
    const inserted = rows.length
      ? await this.db.insert(orderOffers).values(rows).onConflictDoNothing().returning({
          orderId: orderOffers.orderId,
          driverId: orderOffers.driverId,
          dist: orderOffers.distanceMeters,
        })
      : [];
    const sentFor = new Map<string, number>();
    for (const f of inserted) sentFor.set(f.orderId, (sentFor.get(f.orderId) ?? 0) + 1);
    const byId = new Map(waiting.map((o) => [o.id, o]));
    if (inserted.length) {
      this.push.offers(
        inserted.map((f) => ({
          driverId: f.driverId,
          order: byId.get(f.orderId)!,
          earnings: byId.get(f.orderId)!.quote?.driverShare ?? 0,
          toPickupMeters: f.dist,
          seconds: settings.offerSeconds,
        })),
      );
    }

    const stepsToMax = settings.radiusStepKm > 0 ? Math.ceil(Math.max(0, settings.maxRadiusKm - settings.startRadiusKm) / settings.radiusStepKm) : 0;
    const changed: { id: string; started: Date; round: number; alert: boolean }[] = [];
    for (const { order, started, elapsed } of plans) {
      const sent = sentFor.get(order.id) ?? 0;
      const alert = !order.noDriverAt && elapsed >= settings.alertAfterMinutes * 60_000;
      // Everyone in reach has had it: after a pause the search starts again from the first radius,
      // so drivers who missed it, passed, or came online since get it again (never one who gave it back).
      const restart = !sent && elapsed >= (stepsToMax + 1) * settings.offerSeconds * 1000 + settings.reofferMinutes * 60_000;
      if (sent || !order.dispatchStartedAt || alert || restart) {
        changed.push({ id: order.id, started: restart ? now : started, round: order.dispatchRound + (sent ? 1 : 0), alert });
        if (alert) this.push.seller('no_driver', order);
      }
    }
    if (changed.length) {
      await this.db.execute(sql`
        update orders o set dispatch_started_at = c.started, dispatch_round = c.round,
          no_driver_at = case when c.alert then ${now}::timestamptz else o.no_driver_at end
        from json_to_recordset(${JSON.stringify(changed)}::json) as c(id uuid, started timestamptz, round int, alert boolean)
        where o.id = c.id`);
    }
    return inserted.length;
  }

  /** Held orders whose time is near go to drivers: the hold is cleared and the timeline says so. */
  private async releaseHeld(now: Date) {
    const lead = (await this.features.settings()).numbers.holdLeadMinutes;
    const released = await this.db
      .update(orders)
      .set({ readyFrom: null, updatedAt: now })
      // A window's hold already has its lead time in it; a shop-opening hold goes the set minutes early.
      .where(and(isNotNull(orders.readyFrom), sql`${orders.readyFrom} <= ${now}::timestamptz + (case when ${orders.windowStart} is null then ${lead} else 0 end) * interval '1 minute'`))
      .returning({ id: orders.id, status: orders.status });
    for (const o of released) {
      if (o.status === 'pending' || o.status === 'awaiting_location') await recordEvent(this.db, o.id, 'released_hold', null, { by: 'system' }, now);
    }
  }

  /**
   * An order to a known, priced area that the customer has not confirmed goes to drivers after
   * the confirm wait. Orders with no area at all, whose recipient never sent their pin, are
   * cancelled after the pin wait, free, and the seller is told.
   */
  private async expirePinWaits(s: DispatchSettings, now: Date) {
    if (s.confirmWaitMinutes > 0) {
      const sent = await this.db
        .update(orders)
        .set({ status: 'pending', updatedAt: now })
        .where(
          and(
            eq(orders.status, 'awaiting_location'),
            isNotNull(orders.dropZoneId),
            isNotNull(orders.quote),
            lt(orders.createdAt, new Date(now.getTime() - s.confirmWaitMinutes * 60_000)),
          ),
        )
        .returning({ id: orders.id });
      for (const o of sent) await recordEvent(this.db, o.id, 'located', null, { unconfirmed: true, by: 'system' }, now);
    }
    const before = new Date(now.getTime() - s.pinExpireHours * 3600_000);
    const expired = await this.db
      .update(orders)
      .set({ status: 'cancelled', cancelledAt: now, cancelReason: 'pin_expired', cancellationFee: 0, updatedAt: now })
      .where(and(eq(orders.status, 'awaiting_location'), lt(orders.createdAt, before)))
      .returning();
    for (const o of expired) {
      await recordEvent(this.db, o.id, 'cancelled', null, { by: 'system', reason: 'pin_expired', fee: 0 }, now);
      this.push.seller('pin_expired', o);
    }
  }

  /* ---- Helpers ---- */

  async requireActive(driverId: string) {
    const [u] = await this.db.select({ status: users.status, role: users.role }).from(users).where(eq(users.id, driverId));
    if (u?.role !== 'driver' || u.status !== 'active') throw new ApiError('driver_not_active', HttpStatus.FORBIDDEN);
  }

  private async jobRow(driverId: string) {
    return this.db.query.orders.findFirst({
      where: and(eq(orders.driverId, driverId), inArray(orders.status, [...ACTIVE_JOB])),
    });
  }

  private async zoneNames(ids: (string | null)[]) {
    const wanted = ids.filter((i): i is string => !!i);
    if (!wanted.length) return new Map<string, { nameAr: string; nameEn: string }>();
    const rows = await this.db.select({ id: zones.id, nameAr: zones.nameAr, nameEn: zones.nameEn }).from(zones).where(inArray(zones.id, wanted));
    return new Map(rows.map((r) => [r.id, { nameAr: r.nameAr, nameEn: r.nameEn }]));
  }
}

/** Two decimals: about 1 km, enough to judge the trip without showing the door. */
const roughly = (n: number) => Math.round(n * 100) / 100;
