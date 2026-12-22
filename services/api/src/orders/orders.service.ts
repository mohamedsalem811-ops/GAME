import { VoiceService } from '../voice/voice.service';
import { AddressesService } from './addresses.service';
import { FeaturesService } from '../features/features.service';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNull, lt, SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { randomBytes, randomInt } from 'node:crypto';
import {
  RECIPIENT_CHECK_DAYS,
  RecipientCheck,
  SELLER_RATING_DAYS,
  sellerRatingSchema,
  AddressInput,
  allowedVehicles,
  createOrderSchema,
  FREE_CANCEL_STATUSES,
  LatLng,
  orderCode,
  OrderStatus,
  PAID_CANCEL_STATUSES,
  quoteRequestSchema,
  QuoteResponse,
  SellerProfileInput,
  PhotoView,
  AssignedDriver,
  DEFAULT_DISPATCH_SETTINGS,
  dispatchSettingsSchema,
  SavedCustomer,
  HandlingOption,
  handlingClash,
  shopNextOpening,
  shopOpenAt,
  ORDER_VOICE_MAX_SECONDS,
  type DeliveryWindow,
  smsSentToPlace,
  type ShopHours,
  type WindowChoice,
} from '@wasly/shared';

/** Before pickup: the driver still needs the directions. */
const NOTE_VOICE_STATUSES: OrderStatus[] = ['awaiting_location', 'pending', 'assigned'];
import { requireTerms } from '../privacy/legal';
import { ApiError } from '../common/api-error';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, driverProfiles, OrderRow, pickupAddresses, orders, savedPlaces, sellerProfiles, users, ZoneRow } from '../db/schema';
import { eventsFor, recordEvent } from './events';
import { PriceContext, PricingService, zoneSummary } from '../pricing/pricing.service';
import { PhotosService } from '../photos/photos.service';
import { PushService } from '../push/push.service';
import { GeocodeService } from '../geo/geocode.service';
import { FinanceService } from '../money/finance.service';
import { PlacesService } from './places.service';
import { WindowsService } from './windows.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';

type QuoteRequest = z.output<typeof quoteRequestSchema>;
type CreateOrder = z.output<typeof createOrderSchema>;

export function toOrderView(o: OrderRow, zoneNames?: Map<string, ZoneRow>, photos: PhotoView[] = [], driver: AssignedDriver | null = null) {
  const zone = (id: string | null) => (id ? zoneSummary(zoneNames?.get(id) ?? null) : null);
  return {
    id: o.id,
    code: orderCode(o.number),
    sellerId: o.sellerId,
    status: o.status,
    createdAt: o.createdAt,
    pickup: { lat: o.pickupLat, lng: o.pickupLng, zone: zone(o.pickupZoneId), details: o.pickupDetails },
    recipient: { name: o.recipientName, phone: o.recipientPhone },
    drop: {
      lat: o.dropLat,
      lng: o.dropLng,
      zone: zone(o.dropZoneId),
      landmark: o.dropLandmark,
      area: o.dropArea,
      details: o.dropDetails,
      locationShared: !!o.locationSharedAt,
    },
    locationToken: o.status === 'awaiting_location' || !o.locationSharedAt ? o.locationToken : null,
    /** The recipient's tracking link; the seller can share it. */
    trackToken: o.trackToken,
    parcel: { size: o.parcelSize, pieces: o.pieces, weightKg: o.weightKg, description: o.description },
    photos,
    vehicle: o.vehicle,
    notes: o.notes,
    paymentMethod: o.paymentMethod,
    feePayer: o.feePayer,
    goodsAmount: o.goodsAmount,
    quote: o.quote,
    cancelledAt: o.cancelledAt,
    cancelReason: o.cancelReason,
    cancellationFee: o.cancellationFee,
    driver,
    assignedAt: o.assignedAt,
    /** No driver accepted in time: shown as an alert to staff. */
    noDriverAt: o.noDriverAt,
    arrivedPickupAt: o.arrivedPickupAt,
    pickedUpAt: o.pickedUpAt,
    arrivedDropAt: o.arrivedDropAt,
    deliveredAt: o.deliveredAt,
    failedAt: o.failedAt,
    failReason: o.failReason,
    returnedAt: o.returnedAt,
    /** The seller confirmed the returned parcel reached them, or said it didn't. */
    returnConfirmedAt: o.returnConfirmedAt,
    returnDisputedAt: o.returnDisputedAt,
    /** The recipient gives this to the driver; the seller passes it on. Hidden once delivered. */
    deliveryCode: ['delivered', 'returned', 'cancelled'].includes(o.status) ? null : o.deliveryCode,
    cashCollected: o.cashCollected,
    /** The recipient's stars from the tracking page. */
    rating: o.ratingStars ? { stars: o.ratingStars, comment: o.ratingComment } : null,
    /** The seller's own rating of the driver. */
    sellerRating: o.sellerRatingStars ? { stars: o.sellerRatingStars, tags: o.sellerRatingTags ?? [], comment: o.sellerRatingComment } : null,
    canRateDriver: canRateDriver(o),
    /** Held until then (the shop opens); no driver is looked for before it. */
    readyFrom: o.readyFrom,
    /** When the customer will be home. */
    window: o.windowKind && o.windowStart && o.windowEnd ? { kind: o.windowKind, start: o.windowStart.toISOString(), end: o.windowEnd.toISOString(), by: o.windowBy ?? 'customer' } : null,
    handling: o.handling,
    tryAtDoor: o.tryMinutes
      ? {
          minutes: o.tryMinutes,
          fee: o.tryFee ?? 0,
          startedAt: o.tryStartedAt,
          outcome: o.tryOutcome,
          piecesBack: o.tryPiecesBack,
          answer: o.keptSomeAnswer,
        }
      : null,
  };
}

/** Delivered, or back with the seller, with a driver, not rated yet, and within the days allowed. */
function canRateDriver(o: typeof orders.$inferSelect, now = new Date()): boolean {
  const done = o.status === 'delivered' ? o.deliveredAt : o.status === 'returned' ? o.returnedAt : null;
  return !!o.driverId && !!done && !o.sellerRatingStars && now.getTime() - done.getTime() <= SELLER_RATING_DAYS * 24 * 3600_000;
}
export type OrderView = ReturnType<typeof toOrderView>;

@Injectable()
export class OrdersService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly pricing: PricingService,
    private readonly photos: PhotosService,
    private readonly push: PushService,
    private readonly finance: FinanceService,
    private readonly geocode: GeocodeService,
    private readonly features: FeaturesService,
    private readonly addresses: AddressesService,
    private readonly voice: VoiceService,
    private readonly places: PlacesService,
    private readonly whatsapp: WhatsappService,
    private readonly windows: WindowsService,
  ) {}

  /* ---- Seller profile and pickup addresses ---- */

  async profile(sellerId: string) {
    const user = await this.db.query.users.findFirst({ where: eq(users.id, sellerId) });
    const profile = await this.db.query.sellerProfiles.findFirst({ where: eq(sellerProfiles.userId, sellerId) });
    if (!user) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return {
      name: user.name,
      phone: user.phone,
      shopName: profile?.shopName ?? null,
      sellerType: profile?.sellerType ?? null,
      pageUrl: profile?.pageUrl ?? null,
      deal: profile?.deal ?? null,
      complete: !!(user.name && profile?.shopName),
      /** The next build's switches for this shop; an app shows only what is on. */
      features: await this.features.flags(sellerId),
      /** What each try-on wait costs the shop, from Settings. */
      tryFees: await this.features.settings().then((f) => ({ 5: f.numbers.tryFee5, 10: f.numbers.tryFee10 })),
    };
  }

  async updateProfile(sellerId: string, input: SellerProfileInput) {
    await this.db.transaction(async (tx) => {
      if (input.name !== undefined) await tx.update(users).set({ name: input.name, updatedAt: new Date() }).where(eq(users.id, sellerId));
      const values = { shopName: input.shopName, sellerType: input.sellerType, pageUrl: input.pageUrl || null };
      await tx
        .insert(sellerProfiles)
        .values({ userId: sellerId, ...values })
        .onConflictDoUpdate({ target: sellerProfiles.userId, set: { ...values, updatedAt: new Date() } });
    });
    return this.profile(sellerId);
  }

  /**
   * The seller's past recipients, newest first: the latest name and place for each phone, and the
   * last exact pin any of their orders had. Search by name or number.
   */
  /**
   * Has this number refused deliveries before, from any seller? Only counts come back,
   * never which sellers or orders, and only for the last RECIPIENT_CHECK_DAYS.
   */
  async recipientCheck(phone: string, sellerId?: string): Promise<RecipientCheck> {
    const since = new Date(Date.now() - RECIPIENT_CHECK_DAYS * 24 * 3600_000);
    const [r] = await this.db
      .select({
        refused: sql<number>`count(*) filter (where ${orders.failReason} = 'refused')::int`,
        failed: sql<number>`count(*) filter (where ${orders.failedAt} is not null and ${orders.failReason} is distinct from 'refused')::int`,
        delivered: sql<number>`count(*) filter (where ${orders.status} = 'delivered')::int`,
      })
      .from(orders)
      .where(and(eq(orders.recipientPhone, phone), sql`${orders.createdAt} >= ${since}`));
    const refused = r?.refused ?? 0;
    const failed = r?.failed ?? 0;
    const delivered = r?.delivered ?? 0;
    const place = sellerId ? await this.places.hint(sellerId, phone) : null;
    return { refused, failed, delivered, warn: refused > 0 || (failed >= 2 && delivered === 0), ...(place ? { place } : {}) };
  }

  async customers(sellerId: string, q?: string): Promise<SavedCustomer[]> {
    const like = q ? `%${q.replace(/[%_\\]/g, '')}%` : null;
    const digits = q?.replace(/\D/g, '').replace(/^0/, '') ?? '';
    const rows = await this.db.execute<{
      name: string; phone: string; orders: number; last_at: Date; zone_id: string | null; area: string | null; landmark: string | null;
      lat: number | null; lng: number | null;
    }>(sql`
      with mine as (
        -- Recipients erased by the privacy timer are not anyone's customers any more.
        select * from orders where seller_id = ${sellerId} and status <> 'cancelled' and recipient_phone <> 'erased'
      ), latest as (
        select distinct on (recipient_phone) recipient_phone, recipient_name, created_at, drop_zone_id, drop_area, drop_landmark
        from mine order by recipient_phone, created_at desc
      ), pinned as (
        select distinct on (recipient_phone) recipient_phone, drop_lat, drop_lng
        from mine where drop_lat is not null and drop_place_id is null order by recipient_phone, created_at desc
      ), counts as (
        select recipient_phone, count(*)::int as n from mine group by recipient_phone
      )
      select l.recipient_name as name, l.recipient_phone as phone, c.n as orders, l.created_at as last_at,
             -- An area since switched off is left for the seller to choose again.
             case when z.active then l.drop_zone_id end as zone_id, l.drop_area as area, l.drop_landmark as landmark, p.drop_lat as lat, p.drop_lng as lng
      from latest l join counts c using (recipient_phone) left join pinned p using (recipient_phone)
      left join zones z on z.id = l.drop_zone_id
      where ${like ? sql`(l.recipient_name ilike ${like}${digits ? sql` or l.recipient_phone like ${'%' + digits + '%'}` : sql``})` : sql`true`}
      order by l.created_at desc
      limit 30
    `);
    return rows.rows.map((r) => ({
      name: r.name,
      phone: r.phone,
      orders: r.orders,
      lastAt: new Date(r.last_at).toISOString(),
      point: r.lat != null && r.lng != null ? { lat: r.lat, lng: r.lng } : null,
      zoneId: r.zone_id,
      area: r.area,
      landmark: r.landmark,
    }));
  }

  /* ---- Quotes and orders ---- */

  private async resolve(sellerId: string, req: QuoteRequest, ctx: PriceContext) {
    const settings = ctx.settings;
    if (req.parcel.pieces > settings.maxPiecesPerOrder) throw new ApiError('too_many_pieces', HttpStatus.UNPROCESSABLE_ENTITY);
    if (req.paymentMethod === 'cash' && req.goodsAmount > settings.maxCodPerOrder)
      throw new ApiError('cod_too_high', HttpStatus.UNPROCESSABLE_ENTITY, { max: settings.maxCodPerOrder });

    const pickup = await this.addresses.snapshot(sellerId, req.pickup);
    const pickupZone = this.pricing.zoneAt(ctx, pickup);
    if (!pickupZone) throw new ApiError('outside_service_area', HttpStatus.UNPROCESSABLE_ENTITY, { at: 'pickup' });

    let dropZone: ZoneRow | null = null;
    if (req.drop.point) {
      dropZone = this.pricing.zoneAt(ctx, req.drop.point);
      if (!dropZone) throw new ApiError('outside_service_area', HttpStatus.UNPROCESSABLE_ENTITY, { at: 'drop' });
    } else if (req.drop.zoneId) {
      dropZone = ctx.zones.find((z) => z.id === req.drop.zoneId && z.active) ?? null;
      if (!dropZone) throw new ApiError('not_found', HttpStatus.NOT_FOUND, { at: 'drop' });
    }
    const profile = await this.db.query.sellerProfiles.findFirst({ where: eq(sellerProfiles.userId, sellerId) });
    return { pickup, pickupZone, dropZone, deal: profile?.deal ?? null };
  }

  async quote(sellerId: string, req: QuoteRequest): Promise<QuoteResponse> {
    const ctx = await this.pricing.context();
    const { pickupZone, dropZone, deal } = await this.resolve(sellerId, req, ctx);
    const params = {
      pickupZoneId: pickupZone.id,
      size: req.parcel.size,
      weightKg: req.parcel.weightKg,
      pieces: req.parcel.pieces,
      paymentMethod: req.paymentMethod,
      feePayer: req.feePayer,
      goodsAmount: req.goodsAmount,
      deal,
    };
    // Without a drop-off zone yet (recipient's link only), the price is estimated for the same zone.
    const { suggested, vehicles } = this.pricing.quoteAll(ctx, { ...params, dropZoneId: dropZone?.id ?? pickupZone.id });
    return { pickupZone: zoneSummary(pickupZone), dropZone: zoneSummary(dropZone), suggested, vehicles };
  }

  async create(sellerId: string, req: CreateOrder) {
    // A suspended seller's sign-in may not have run out yet.
    const [me] = await this.db.select({ status: users.status }).from(users).where(eq(users.id, sellerId));
    if (me?.status === 'suspended') throw new ApiError('account_suspended', HttpStatus.FORBIDDEN);
    await requireTerms(this.db, sellerId);
    const ctx = await this.pricing.context();
    // The customer's one saved door, for a shop that has delivered to them: no pin wait.
    const place = !req.drop.point ? await this.places.straightTo(sellerId, req.recipient.phone) : null;
    if (place && this.pricing.zoneAt(ctx, place)) {
      req = { ...req, drop: { ...req.drop, point: { lat: place.lat, lng: place.lng }, zoneId: undefined, askRecipient: false, area: req.drop.area ?? place.area ?? undefined } };
    }
    const placeUsed = place && req.drop.point ? place : null;
    const { pickup, pickupZone, dropZone, deal } = await this.resolve(sellerId, req, ctx);

    let quote = null;
    if (dropZone) {
      const { vehicles } = this.pricing.quoteAll(ctx, {
        pickupZoneId: pickupZone.id,
        dropZoneId: dropZone.id,
        size: req.parcel.size,
        weightKg: req.parcel.weightKg,
        pieces: req.parcel.pieces,
        paymentMethod: req.paymentMethod,
        feePayer: req.feePayer,
        goodsAmount: req.goodsAmount,
        deal,
      });
      const chosen = vehicles.find((v) => v.vehicle === req.vehicle)!;
      if (!chosen.available) {
        const fits = allowedVehicles(req.parcel.size, req.parcel.weightKg, req.parcel.pieces).includes(req.vehicle);
        throw new ApiError(fits ? 'no_price' : 'vehicle_too_small', HttpStatus.UNPROCESSABLE_ENTITY);
      }
      quote = chosen.quote;
    }

    // A delivery window the shop set (the customer said when on the phone): held until just before it.
    const now = new Date();
    let readyFrom: Date | null = null;
    let window: DeliveryWindow | null = null;
    if (req.window && req.window.kind !== 'now') {
      if (!(await this.windows.on(sellerId))) throw new ApiError('feature_off', HttpStatus.FORBIDDEN);
      const hours = (await this.features.on('shopHours', sellerId)) ? pickup.hours : [];
      ({ window, readyFrom } = await this.windows.resolve({ sellerId, pickupAddressId: null, hours }, req.window, now));
    }
    // An area without a pin: the customer confirms on their link before a driver goes out (a window counts as confirmed).
    const confirmFirst = !window && !req.drop.point && !req.drop.askRecipient && !!dropZone && (await this.dispatchSettings()).confirmAreaOrders;
    const needsPin = (req.drop.askRecipient || confirmFirst) && !req.drop.point;
    const status: OrderStatus = needsPin ? 'awaiting_location' : 'pending';
    const goods = req.paymentMethod === 'prepaid' ? 0 : req.goodsAmount;
    // Closed now: the shop chooses to send it at opening, else it is told when that is.
    if (!window && pickup.hours.length && !shopOpenAt(pickup.hours, now) && (await this.features.on('shopHours', sellerId))) {
      const opensAt = shopNextOpening(pickup.hours, now);
      if (!req.sendAtOpening) throw new ApiError('shop_closed', HttpStatus.CONFLICT, { opensAt: opensAt?.toISOString() ?? null });
      readyFrom = opensAt;
    }
    let handling: HandlingOption[] = [];
    if (await this.features.on('handling', sellerId)) {
      handling = req.handling ?? pickup.handling;
      if (handlingClash(handling)) throw new ApiError('handling_clash', HttpStatus.UNPROCESSABLE_ENTITY);
    }
    // Trying on at the door: a paid wait, for cash orders only, so a part kept is paid at the door.
    let tryMinutes: number | null = null;
    let tryFee: number | null = null;
    if (handling.includes('try_on')) {
      if (!(await this.features.on('tryAtDoor', sellerId))) throw new ApiError('feature_off', HttpStatus.FORBIDDEN);
      if (!req.tryMinutes || req.paymentMethod !== 'cash') throw new ApiError('invalid_input', HttpStatus.UNPROCESSABLE_ENTITY);
      const n = (await this.features.settings()).numbers;
      tryMinutes = req.tryMinutes;
      tryFee = tryMinutes === 5 ? n.tryFee5 : n.tryFee10;
    }
    const codeFrom = await this.deliveryCodeFrom();
    const deliveryCode = req.goodsAmount >= codeFrom ? String(randomInt(0, 10_000)).padStart(4, '0') : null;

    const [row] = await this.db.transaction(async (tx) => {
      const inserted = await tx
        .insert(orders)
        .values({
          sellerId,
          status,
          pickupLat: pickup.lat,
          pickupLng: pickup.lng,
          pickupZoneId: pickupZone.id,
          pickupDetails: pickup.details ?? null,
          pickupAddressId: pickup.addressId,
          pickupLabel: pickup.label,
          pickupNote: pickup.note,
          pickupPhone: pickup.phone,
          recipientName: req.recipient.name,
          recipientPhone: req.recipient.phone,
          dropLat: req.drop.point?.lat ?? null,
          dropLng: req.drop.point?.lng ?? null,
          dropZoneId: dropZone?.id ?? null,
          dropLandmark: req.drop.landmark ?? null,
          dropArea: req.drop.area ?? null,
          dropDetails: placeUsed?.details ?? null,
          dropPlaceId: placeUsed?.id ?? null,
          locationSharedAt: placeUsed ? new Date() : null,
          // A saved place: the customer still gets a link to change it.
          locationToken: needsPin || req.drop.askRecipient || placeUsed ? randomBytes(12).toString('base64url') : null,
          trackToken: randomBytes(12).toString('base64url'),
          parcelSize: req.parcel.size,
          pieces: req.parcel.pieces,
          weightKg: req.parcel.weightKg,
          description: req.parcel.description ?? null,
          notes: req.notes ?? null,
          vehicle: req.vehicle,
          paymentMethod: req.paymentMethod,
          feePayer: req.feePayer,
          goodsAmount: goods,
          quote,
          deliveryCode,
          readyFrom,
          windowKind: window?.kind ?? null,
          windowStart: window ? new Date(window.start) : null,
          windowEnd: window ? new Date(window.end) : null,
          windowBy: window ? 'shop' : null,
          handling,
          tryMinutes,
          tryFee,
        })
        .returning();
      await this.photos.attach(tx, inserted[0].id, sellerId, 'parcel', req.photoIds);
      await tx.insert(auditLog).values({ actorId: sellerId, action: 'order.create', targetId: inserted[0].id });
      await recordEvent(tx, inserted[0].id, 'created', sellerId);
      if (window) await recordEvent(tx, inserted[0].id, 'window', sellerId, { kind: window.kind, start: window.start, end: window.end, by: 'shop' });
      else if (readyFrom) await recordEvent(tx, inserted[0].id, 'held', sellerId, { until: readyFrom.toISOString(), why: 'shop_closed' });
      return inserted;
    });
    if (!row.dropArea) this.geocode.fillDropArea(row.id, row.dropLat, row.dropLng);
    if (placeUsed && row.locationToken) {
      await this.places.touch(placeUsed.id);
      await recordEvent(this.db, row.id, 'located', null, { savedPlace: true });
      const shop = (await this.db.query.sellerProfiles.findFirst({ where: eq(sellerProfiles.userId, sellerId) }))?.shopName ?? 'المتجر';
      await this.whatsapp
        .send({
          template: 'savedPlace',
          phone: row.recipientPhone,
          sellerId,
          orderId: row.id,
          params: [shop, placeUsed.name],
          link: `${row.locationToken}.${this.places.key(row.locationToken)}`,
          text: smsSentToPlace(shop, placeUsed.name, this.places.pinLink(row.locationToken)),
        })
        .catch(() => undefined);
    }
    return this.view(row, ctx);
  }

  async list(where: SQL | undefined, opts: { limit: number; before?: string }) {
    const ctx = await this.pricing.context();
    // Time and id together, so orders created in the same instant are never skipped or repeated.
    const after = !opts.before
      ? undefined
      : opts.before.includes('T')
        ? lt(orders.createdAt, new Date(opts.before))
        : sql`(${orders.createdAt}, ${orders.id}) < (select o.created_at, o.id from orders o where o.id = ${opts.before})`;
    const conds = [where, after].filter(Boolean) as SQL[];
    const rows = await this.db
      .select()
      .from(orders)
      .where(conds.length ? and(...conds) : undefined)
      .orderBy(desc(orders.createdAt), desc(orders.id))
      .limit(opts.limit + 1);
    const page = rows.slice(0, opts.limit);
    return {
      orders: await this.views(page, ctx),
      next: rows.length > opts.limit ? page[page.length - 1].id : null,
    };
  }

  listForSeller(sellerId: string, opts: { limit: number; before?: string; statuses?: OrderStatus[] }) {
    return this.list(and(eq(orders.sellerId, sellerId), opts.statuses?.length ? inArray(orders.status, opts.statuses) : undefined), opts);
  }

  async get(id: string, sellerId?: string) {
    const row = await this.db.query.orders.findFirst({
      where: sellerId ? and(eq(orders.id, id), eq(orders.sellerId, sellerId)) : eq(orders.id, id),
    });
    if (!row) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    const ctx = await this.pricing.context();
    // What cancelling now would cost, so the app can say it before the seller confirms.
    const cancelFeeNow = PAID_CANCEL_STATUSES.includes(row.status) ? ctx.settings.cancellationFee : FREE_CANCEL_STATUSES.includes(row.status) ? 0 : null;
    return { ...(await this.view(row, ctx)), cancelFeeNow, events: await eventsFor(this.db, row.id) };
  }

  /** The seller rates the driver once, after delivery or the return. */
  async rateDriver(sellerId: string, id: string, input: z.output<typeof sellerRatingSchema>) {
    const row = await this.db.query.orders.findFirst({ where: and(eq(orders.id, id), eq(orders.sellerId, sellerId)) });
    if (!row) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (!canRateDriver(row)) throw new ApiError('cannot_rate', HttpStatus.CONFLICT);
    const [done] = await this.db
      .update(orders)
      .set({ sellerRatingStars: input.stars, sellerRatingTags: input.tags, sellerRatingComment: input.comment || null, sellerRatedAt: new Date() })
      .where(and(eq(orders.id, id), isNull(orders.sellerRatingStars)))
      .returning({ id: orders.id });
    if (!done) throw new ApiError('cannot_rate', HttpStatus.CONFLICT);
    await this.db.insert(auditLog).values({ actorId: sellerId, action: 'order.driver_rated', targetId: id, data: { driverId: row.driverId, stars: input.stars, tags: input.tags } });
    return this.get(id, sellerId);
  }

  /** Free until a driver accepts; after that the cancellation fee applies; after pickup it is too late. */
  /**
   * The shop's voice note for the driver, up to 20 seconds. Until pickup it can be recorded
   * again; the new one replaces the old.
   */
  async setNoteVoice(sellerId: string, id: string, audio: Buffer) {
    const [o] = await this.db.select().from(orders).where(and(eq(orders.id, id), eq(orders.sellerId, sellerId)));
    if (!o) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (!NOTE_VOICE_STATUSES.includes(o.status)) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    const stored = await this.voice.store(audio, ORDER_VOICE_MAX_SECONDS);
    const [moved] = await this.db
      .update(orders)
      .set({ noteVoiceKey: stored.key, noteVoiceSeconds: stored.seconds, updatedAt: new Date() })
      .where(and(eq(orders.id, id), inArray(orders.status, NOTE_VOICE_STATUSES)))
      .returning({ id: orders.id });
    if (!moved) {
      await this.voice.remove(stored.key).catch(() => undefined);
      throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    }
    if (o.noteVoiceKey) await this.voice.remove(o.noteVoiceKey).catch(() => undefined);
    return this.voice.view(stored.key, stored.seconds);
  }

  async cancel(sellerId: string, id: string, reason?: string) {
    const settings = await this.pricing.settings();
    const row = await this.db.query.orders.findFirst({ where: and(eq(orders.id, id), eq(orders.sellerId, sellerId)) });
    if (!row) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    const free = FREE_CANCEL_STATUSES.includes(row.status);
    if (!free && !PAID_CANCEL_STATUSES.includes(row.status)) throw new ApiError('cannot_cancel', HttpStatus.CONFLICT);
    const updated = await this.db.transaction(async (tx) => {
      const [u] = await tx
        .update(orders)
        .set({
          status: 'cancelled',
          cancelledAt: new Date(),
          cancelReason: reason ?? null,
          cancellationFee: free ? 0 : settings.cancellationFee,
          updatedAt: new Date(),
        })
        .where(and(eq(orders.id, id), eq(orders.status, row.status)))
        .returning();
      if (!u) throw new ApiError('cannot_cancel', HttpStatus.CONFLICT);
      // The fee is shared with the driver who had accepted and was on the way.
      await this.finance.onCancelled(tx, row, u.cancellationFee, sellerId);
      return u;
    });
    await this.db.insert(auditLog).values({ actorId: sellerId, action: 'order.cancel', targetId: id, data: { fee: updated.cancellationFee } });
    await recordEvent(this.db, id, 'cancelled', sellerId, { fee: updated.cancellationFee, reason: reason ?? null });
    if (row.driverId) {
      this.push.orderCancelled(row.driverId, row);
      // The shop's own card is pinned while a driver is on the way: it ends with the order.
      this.push.orderCard(updated, { stage: 'cancelled', progress: null, arrivesAt: null });
    }
    return this.view(updated, await this.pricing.context());
  }

  /* ---- Recipient's pin link (no login) ---- */

  async byLocationToken(token: string, k?: string) {
    const row = await this.db.query.orders.findFirst({ where: eq(orders.locationToken, token) });
    if (!row || row.status === 'cancelled') throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    const profile = await this.db.query.sellerProfiles.findFirst({ where: eq(sellerProfiles.userId, row.sellerId) });
    return {
      code: orderCode(row.number),
      shopName: profile?.shopName ?? null,
      recipientName: row.recipientName,
      landmark: row.dropLandmark,
      area: row.dropArea,
      shared: !!row.locationSharedAt,
      /** Without a pin, the area is enough: the customer can just confirm they are ready. */
      canConfirm: row.status === 'awaiting_location' && !!row.dropZoneId && !!row.quote,
      /** The amount to prepare, once the price is known. */
      toPay: row.quote ? row.quote.recipientPays : null,
      paymentMethod: row.paymentMethod,
      status: row.status,
      /** The recipient reads this to the driver at the door. */
      deliveryCode: ['assigned', 'picked_up'].includes(row.status) ? row.deliveryCode : null,
      /** Once the pin is in, the same recipient follows the order here. */
      trackToken: row.trackToken,
      transfer: await this.finance.transferInfo(row),
      /** The customer's saved places as one-tap buttons: only on Wasly's own link, while the pin can still change. */
      places: ['awaiting_location', 'pending'].includes(row.status) ? await this.places.choices(row.sellerId, row.recipientPhone, token, k) : [],
      /** When the customer will be home: the choices, while windows are on and no driver has it yet. */
      windows: await this.windows.choices(row),
      window: this.windows.view(row),
      /** Saving the place is offered only on Wasly's own link. */
      canSave: this.places.keyOk(token, k) && (await this.places.on(row.sellerId)),
      /** Sent to a saved place: its name, so the page says where it is going. */
      placeName: row.dropPlaceId ? ((await this.db.query.savedPlaces.findFirst({ where: eq(savedPlaces.id, row.dropPlaceId) }))?.name ?? null) : null,
    };
  }

  /** One tap on a saved place: the same as dropping its pin. */
  async usePlace(token: string, placeId: string, k: string, window?: WindowChoice) {
    const row = await this.db.query.orders.findFirst({ where: eq(orders.locationToken, token) });
    if (!row || row.status === 'cancelled') throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (!this.places.keyOk(token, k) || !(await this.places.on(row.sellerId))) throw new ApiError('forbidden', HttpStatus.FORBIDDEN);
    const place = await this.places.get(row.recipientPhone, placeId);
    const out = await this.setRecipientLocation(token, { lat: place.lat, lng: place.lng, details: place.details ?? undefined }, { placeId: place.id, window });
    await this.places.touch(place.id);
    return out;
  }

  /**
   * The recipient drops their pin. The drop-off zone and price are set (or
   * updated) from it, and an order waiting for the pin moves on to dispatch.
   */
  async setRecipientLocation(token: string, point: LatLng & { details?: string }, opts: { placeId?: string; k?: string; save?: { name: string }; window?: WindowChoice } = {}) {
    const row = await this.db.query.orders.findFirst({ where: eq(orders.locationToken, token) });
    if (!row || row.status === 'cancelled') throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    // Once a driver has accepted, the price and the drop-off are fixed: only the office can move the pin.
    if (!['awaiting_location', 'pending'].includes(row.status)) throw new ApiError('pin_locked', HttpStatus.CONFLICT);
    const ctx = await this.pricing.context();
    const zone = this.pricing.zoneAt(ctx, point);
    if (!zone) throw new ApiError('outside_service_area', HttpStatus.UNPROCESSABLE_ENTITY);
    const profile = await this.db.query.sellerProfiles.findFirst({ where: eq(sellerProfiles.userId, row.sellerId) });
    const { vehicles } = this.pricing.quoteAll(ctx, { ...chosenParams(row, row.pickupZoneId, zone.id), deal: profile?.deal ?? null });
    const chosen = vehicles.find((v) => v.vehicle === row.vehicle);
    if (!chosen?.available) throw new ApiError('no_price', HttpStatus.UNPROCESSABLE_ENTITY);
    // The customer ticked "save": only on Wasly's own link, while the feature is on for the shop.
    let placeId = opts.placeId ?? null;
    if (opts.save && (!this.places.keyOk(token, opts.k) || !(await this.places.on(row.sellerId)))) throw new ApiError('forbidden', HttpStatus.FORBIDDEN);
    // Only once everything about the pin is known to be fine: a refused pin changes nothing.
    if (opts.window) await this.windows.apply(row, opts.window, 'customer', null);
    if (opts.save) {
      const saved = await this.places.save(row.recipientPhone, opts.save.name, point, { zoneId: zone.id, area: row.dropArea ?? zone.nameAr, details: point.details ?? null });
      placeId = saved.id;
    }
    const [updated] = await this.db
      .update(orders)
      .set({
        dropLat: point.lat,
        dropLng: point.lng,
        dropZoneId: zone.id,
        dropDetails: point.details ?? row.dropDetails,
        dropPlaceId: placeId,
        locationSharedAt: new Date(),
        quote: chosen.quote,
        status: row.status === 'awaiting_location' ? 'pending' : row.status,
        updatedAt: new Date(),
      })
      .where(and(eq(orders.id, row.id), eq(orders.status, row.status)))
      .returning();
    if (!updated) throw new ApiError('pin_locked', HttpStatus.CONFLICT);
    await recordEvent(this.db, row.id, 'located', null, { moved: !!row.locationSharedAt });
    if (!updated.dropArea) this.geocode.fillDropArea(updated.id, point.lat, point.lng);
    return { saved: !!opts.save, code: orderCode(updated.number), zone: zoneSummary(zone), toPay: updated.quote!.recipientPays, transfer: await this.finance.transferInfo(updated) };
  }

  private async dispatchSettings() {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, 'dispatch') });
    const parsed = dispatchSettingsSchema.safeParse({ ...DEFAULT_DISPATCH_SETTINGS, ...((row?.value as object) ?? {}) });
    return parsed.success ? parsed.data : DEFAULT_DISPATCH_SETTINGS;
  }

  private async deliveryCodeFrom() {
    return (await this.dispatchSettings()).deliveryCodeFrom;
  }

  /** The windows a shop can set on a new order from one of its addresses. */
  async windowChoices(sellerId: string, addressId?: string) {
    if (!(await this.windows.on(sellerId))) return { options: [], slots: [] };
    let hours: ShopHours = [];
    if (addressId && (await this.features.on('shopHours', sellerId))) {
      const a = await this.db.query.pickupAddresses.findFirst({ where: and(eq(pickupAddresses.id, addressId), eq(pickupAddresses.sellerId, sellerId)) });
      hours = a?.hours ?? [];
    }
    return this.windows.choicesFor(hours);
  }

  /** The customer changes when they will be home, from the pin link or the tracking link, until a driver is assigned. */
  async setWindowByToken(link: 'locate' | 'track', token: string, window: WindowChoice) {
    const row = await this.db.query.orders.findFirst({ where: eq(link === 'locate' ? orders.locationToken : orders.trackToken, token) });
    if (!row || row.status === 'cancelled') throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return { window: await this.windows.apply(row, window, 'customer', null) };
  }

  /**
   * The customer can't or won't drop a pin, but the seller gave the area: they confirm they are
   * ready, and the order goes to a driver who calls them when near.
   */
  async confirmRecipient(token: string, details?: string, window?: WindowChoice) {
    const row = await this.db.query.orders.findFirst({ where: eq(orders.locationToken, token) });
    if (!row || row.status === 'cancelled') throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (row.status !== 'awaiting_location' || !row.dropZoneId || !row.quote) throw new ApiError('pin_locked', HttpStatus.CONFLICT);
    // Choosing when to be home counts as "ready" too.
    if (window) await this.windows.apply(row, window, 'customer', null);
    const [updated] = await this.db
      .update(orders)
      .set({ status: 'pending', dropDetails: details ?? row.dropDetails, updatedAt: new Date() })
      .where(and(eq(orders.id, row.id), eq(orders.status, 'awaiting_location')))
      .returning();
    if (!updated) throw new ApiError('pin_locked', HttpStatus.CONFLICT);
    await recordEvent(this.db, row.id, 'located', null, { confirmed: true });
    return { code: orderCode(updated.number), toPay: updated.quote!.recipientPays, transfer: await this.finance.transferInfo(updated) };
  }

  private async view(o: OrderRow, ctx: PriceContext) {
    return (await this.views([o], ctx))[0];
  }

  private async views(rows: OrderRow[], ctx: PriceContext) {
    const zones = new Map(ctx.zones.map((z) => [z.id, z]));
    const photos = await this.photos.forOrders(rows.map((o) => o.id));
    const drivers = await this.drivers(rows.map((o) => o.driverId).filter((id): id is string => !!id));
    return rows.map((o) => ({
      // A saved place: the shop sees the area, never the point or the door details.
      ...toOrderView(o.dropPlaceId ? { ...o, dropLat: null, dropLng: null, dropDetails: null } : o, zones, photos.get(o.id), o.driverId ? (drivers.get(o.driverId) ?? null) : null),
      noteVoice: o.noteVoiceKey && o.noteVoiceSeconds ? this.voice.view(o.noteVoiceKey, o.noteVoiceSeconds) : null,
    }));
  }

  private async drivers(ids: string[]): Promise<Map<string, AssignedDriver>> {
    if (!ids.length) return new Map();
    const rows = await this.db
      .select({
        id: users.id,
        name: users.name,
        phone: users.phone,
        vehicleType: driverProfiles.vehicleType,
        plate: driverProfiles.plate,
        vehicleModel: driverProfiles.vehicleModel,
      })
      .from(users)
      .leftJoin(driverProfiles, eq(driverProfiles.userId, users.id))
      .where(inArray(users.id, [...new Set(ids)]));
    return new Map(rows.map((r) => [r.id, r]));
  }
}

function chosenParams(
  src: { parcel?: { size: OrderRow['parcelSize']; weightKg: number; pieces: number }; parcelSize?: OrderRow['parcelSize']; weightKg?: number; pieces?: number; paymentMethod: OrderRow['paymentMethod']; feePayer: OrderRow['feePayer']; goodsAmount: number },
  pickupZoneId: string,
  dropZoneId: string,
) {
  return {
    pickupZoneId,
    dropZoneId,
    size: src.parcel?.size ?? src.parcelSize!,
    weightKg: src.parcel?.weightKg ?? src.weightKg!,
    pieces: src.parcel?.pieces ?? src.pieces!,
    paymentMethod: src.paymentMethod,
    feePayer: src.feePayer,
    goodsAmount: src.goodsAmount,
  };
}
