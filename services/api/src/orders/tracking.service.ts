import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, isNotNull, isNull, lt } from 'drizzle-orm';
import { z } from 'zod';
import {
  DEFAULT_DISPATCH_SETTINGS,
  dispatchSettingsSchema,
  distanceMeters,
  etaMinutes,
  LatLng,
  orderCode,
  ratingSchema,
  SellerLiveView,
  toLyd,
  TrackStage,
  trackProgress,
  trackStage,
  TrackView,
  smsPinReminder,
} from '@wasly/shared';
import { APP_CONFIG, AppConfig } from '../config';
import { ApiError } from '../common/api-error';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, driverProfiles, OrderRow, orders, sellerProfiles, users } from '../db/schema';
import { ChatService } from './chat.service';
import { FinanceService } from '../money/finance.service';
import { PlacesService } from './places.service';
import { WindowsService } from './windows.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { recordEvent } from './events';

/** The driver's number and position are shared only while the parcel is on its way. */
const ACTIVE: OrderRow['status'][] = ['assigned', 'picked_up'];

type DriverRow = {
  name: string | null;
  phone: string;
  vehicleType: (typeof driverProfiles.$inferSelect)['vehicleType'];
  vehicleModel: string | null;
  plate: string | null;
  lastLat: number | null;
  lastLng: number | null;
  lastLocationAt: Date | null;
};

/** The recipient's tracking link, the seller's live view, and the rating. */
@Injectable()
export class TrackingService {
  private readonly logger = new Logger('Tracking');

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly whatsapp: WhatsappService,
    private readonly chat: ChatService,
    private readonly finance: FinanceService,
    private readonly places: PlacesService,
    private readonly windows: WindowsService,
  ) {}

  link(token: string) {
    return `${this.config.PUBLIC_TRACK_URL.replace(/\/$/, '')}/t/${token}`;
  }

  async byToken(token: string): Promise<TrackView> {
    const o = await this.db.query.orders.findFirst({ where: eq(orders.trackToken, token) });
    if (!o) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    const [profile, driver] = await Promise.all([
      this.db.query.sellerProfiles.findFirst({ where: eq(sellerProfiles.userId, o.sellerId) }),
      o.driverId ? this.driver(o.driverId) : null,
    ]);
    const stage = trackStage(o);
    const active = ACTIVE.includes(o.status);
    const live = this.live(o, stage, driver);
    return {
      code: orderCode(o.number),
      shopName: profile?.shopName ?? null,
      stage,
      status: o.status,
      recipientFirstName: o.recipientName.split(/\s+/)[0],
      pinToken: o.status === 'awaiting_location' ? o.locationToken : null,
      toPay: o.paymentMethod !== 'transfer' && o.quote && o.quote.recipientPays > 0 ? o.quote.recipientPays : null,
      transfer: await this.finance.transferInfo(o),
      paymentMethod: o.paymentMethod,
      deliveryCode: active ? o.deliveryCode : null,
      driver: driver
        ? {
            firstName: driver.name?.split(/\s+/)[0] ?? null,
            vehicleType: driver.vehicleType,
            vehicleModel: driver.vehicleModel,
            plate: driver.plate,
            phone: active ? driver.phone : null,
          }
        : null,
      // Before pickup the driver may be anywhere; the recipient sees them only once they carry the parcel.
      driverAt: stage === 'on_the_way' || stage === 'arrived' ? live.driverAt : null,
      drop: o.dropLat !== null && o.dropLng !== null ? { lat: o.dropLat, lng: o.dropLng } : null,
      progress: live.progress,
      etaMinutes: stage === 'on_the_way' ? live.etaMinutes : null,
      steps: this.steps(o),
      rating: o.ratingStars ? { stars: o.ratingStars, comment: o.ratingComment } : null,
      canRate: o.status === 'delivered' && !o.ratingStars,
      chatOpen: active && !!o.driverId,
      chatUnread: (await this.chat.unread(o.id, 'recipient')).driver_recipient ?? 0,
      handling: o.handling,
      readyFrom: o.readyFrom?.toISOString() ?? null,
      window: this.windows.view(o),
      /** The customer can still change when they will be home. */
      windows: await this.windows.choices(o),
      tryMinutes: o.tryMinutes,
      tryStartedAt: active && o.tryStartedAt && !o.tryOutcome ? o.tryStartedAt.toISOString() : null,
    };
  }

  /** The recipient rates the delivery once, after it arrives. */
  async rate(token: string, input: z.output<typeof ratingSchema>) {
    const [row] = await this.db
      .update(orders)
      .set({ ratingStars: input.stars, ratingComment: input.comment || null, ratedAt: new Date() })
      .where(and(eq(orders.trackToken, token), eq(orders.status, 'delivered'), isNull(orders.ratingStars)))
      .returning({ id: orders.id });
    if (!row) {
      const exists = await this.db.query.orders.findFirst({ where: eq(orders.trackToken, token), columns: { id: true } });
      throw exists ? new ApiError('cannot_rate', HttpStatus.CONFLICT) : new ApiError('not_found', HttpStatus.NOT_FOUND);
    }
    await this.db.insert(auditLog).values({ action: 'order.rated', targetId: row.id, data: { stars: input.stars } });
    return this.byToken(token);
  }

  /** For the seller's order screen, polled while the order is moving. */
  async sellerLive(sellerId: string, orderId: string): Promise<SellerLiveView> {
    const o = await this.db.query.orders.findFirst({ where: and(eq(orders.id, orderId), eq(orders.sellerId, sellerId)) });
    if (!o) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    const driver = o.driverId && ACTIVE.includes(o.status) ? await this.driver(o.driverId) : null;
    return { ...this.live(o, trackStage(o), driver), unread: (await this.chat.unread(o.id, 'seller')).seller_driver ?? 0 };
  }

  /** The driver picked the parcel up: text the recipient their tracking link, once. */
  async sendTrackingSms(orderId: string) {
    try {
      const before = await this.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
      if (!before) return;
      const cashDue = before.paymentMethod === 'cash' && before.quote ? before.quote.recipientPays : 0;
      const template = cashDue > 0 ? 'onTheWayCash' : 'onTheWay';
      const smsOn = await this.smsOn();
      if (!smsOn && !(await this.whatsapp.canSend({ template, sellerId: before.sellerId, phone: before.recipientPhone }))) return;
      const [o] = await this.db
        .update(orders)
        .set({ trackSmsAt: new Date() })
        .where(and(eq(orders.id, orderId), isNull(orders.trackSmsAt)))
        .returning();
      if (!o?.trackToken) return;
      const profile = await this.db.query.sellerProfiles.findFirst({ where: eq(sellerProfiles.userId, o.sellerId) });
      const shop = profile?.shopName ?? 'المتجر';
      const cash = cashDue > 0 ? ` جهّز ${toLyd(cashDue)} د.ل.` : '';
      const driver = o.driverId ? (await this.driver(o.driverId))?.name?.split(/\s+/)[0] : null;
      await this.whatsapp.send({
        template,
        phone: o.recipientPhone,
        sellerId: o.sellerId,
        orderId: o.id,
        params: [shop, driver ?? 'وصّلي', ...(cashDue > 0 ? [String(toLyd(cashDue))] : [])],
        link: o.trackToken,
        text: smsOn ? `طلبك من ${shop} في الطريق مع وصّلي.${cash} تابعه هنا: ${this.link(o.trackToken)}` : null,
      });
    } catch (e) {
      // A missed SMS must never stop the delivery step; the seller can still share the link.
      this.logger.warn(`Tracking SMS for ${orderId} failed: ${(e as Error).message}`);
    }
  }

  /**
   * Orders still waiting for the recipient's pin after the set minutes: one SMS with the pin
   * link, in the shop's name. Marked first, so two servers never send it twice.
   */
  async sendPinReminders(minutes: number, now = new Date()) {
    if (minutes <= 0) return 0;
    const due = await this.db
      .update(orders)
      .set({ pinReminderAt: now })
      .where(
        and(
          eq(orders.status, 'awaiting_location'),
          isNull(orders.pinReminderAt),
          isNotNull(orders.locationToken),
          lt(orders.createdAt, new Date(now.getTime() - minutes * 60_000)),
        ),
      )
      .returning();
    for (const o of due) {
      try {
        const profile = await this.db.query.sellerProfiles.findFirst({ where: eq(sellerProfiles.userId, o.sellerId) });
        const shop = profile?.shopName ?? 'المتجر';
        const link = this.places.pinLink(o.locationToken!);
        // An area order only needs a "ready" (or a pin); the others need the pin.
        const areaKnown = !!(o.dropZoneId && o.quote);
        const windows = await this.windows.on(o.sellerId);
        const key = this.places.key(o.locationToken!);
        const saved = !areaKnown && (await this.places.choices(o.sellerId, o.recipientPhone, o.locationToken!, key)).length > 0;
        await this.whatsapp.send({
          template: areaKnown ? (windows ? 'readyWindows' : 'ready') : saved ? 'locationSaved' : 'location',
          phone: o.recipientPhone,
          sellerId: o.sellerId,
          orderId: o.id,
          params: [shop],
          link: `${o.locationToken}.${key}`,
          text: smsPinReminder(shop, link, { areaKnown, windows }),
        });
        await recordEvent(this.db, o.id, 'pin_reminder', null, {}, now);
      } catch (e) {
        this.logger.warn(`Pin reminder for ${o.id} failed: ${(e as Error).message}`);
      }
    }
    return due.length;
  }

  /** The delivered card, on WhatsApp only. Never holds up the driver. */
  async sendDelivered(orderId: string) {
    try {
      const o = await this.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
      if (!o?.trackToken || o.status !== 'delivered') return;
      const profile = await this.db.query.sellerProfiles.findFirst({ where: eq(sellerProfiles.userId, o.sellerId) });
      await this.whatsapp.send({
        template: 'delivered',
        phone: o.recipientPhone,
        sellerId: o.sellerId,
        orderId: o.id,
        params: [profile?.shopName ?? 'المتجر'],
        link: o.trackToken,
        image: `${this.link(o.trackToken)}/card`,
        text: null,
      });
    } catch (e) {
      this.logger.warn(`Delivered message for ${orderId} failed: ${(e as Error).message}`);
    }
  }

  /** The driver started the try-on wait: tell the customer how long it is, on WhatsApp only. */
  async sendTryStarted(o: Pick<OrderRow, 'id' | 'sellerId' | 'recipientPhone' | 'tryMinutes'>) {
    try {
      await this.whatsapp.send({ template: 'tryAtDoor', phone: o.recipientPhone, sellerId: o.sellerId, orderId: o.id, params: [String(o.tryMinutes)], text: null });
    } catch (e) {
      this.logger.warn(`Try message for ${o.id} failed: ${(e as Error).message}`);
    }
  }

  /** What the shop's order card shows now. */
  async cardOf(o: OrderRow) {
    const stage = trackStage(o);
    return this.live(o, stage, o.driverId ? await this.driver(o.driverId) : null);
  }

  private live(o: OrderRow, stage: TrackStage, driver: DriverRow | null): Omit<SellerLiveView, 'unread'> {
    const driverAt =
      driver && driver.lastLat !== null && driver.lastLng !== null && driver.lastLocationAt
        ? { lat: driver.lastLat, lng: driver.lastLng, at: driver.lastLocationAt.toISOString() }
        : null;
    const pickup: LatLng = { lat: o.pickupLat, lng: o.pickupLng };
    const drop: LatLng | null = o.dropLat !== null && o.dropLng !== null ? { lat: o.dropLat, lng: o.dropLng } : null;
    // Before pickup the next stop is the shop; after, the door.
    const next = stage === 'to_pickup' ? pickup : stage === 'on_the_way' ? drop : null;
    const metersLeft = driverAt && next ? Math.round(distanceMeters(driverAt, next)) : null;
    return {
      stage,
      driverAt: ACTIVE.includes(o.status) ? driverAt : null,
      progress: trackProgress(stage, pickup, driverAt, drop),
      etaMinutes: metersLeft !== null ? etaMinutes(metersLeft, o.vehicle) : null,
      metersLeft,
    };
  }

  private steps(o: OrderRow) {
    const steps: { stage: TrackStage; at: Date | null }[] = [
      { stage: 'finding_driver', at: o.dispatchStartedAt },
      { stage: 'to_pickup', at: o.assignedAt },
      { stage: 'on_the_way', at: o.pickedUpAt },
      { stage: 'arrived', at: o.arrivedDropAt },
      { stage: 'delivered', at: o.deliveredAt },
      { stage: 'not_delivered', at: o.failedAt },
      { stage: 'cancelled', at: o.cancelledAt },
    ];
    return steps.filter((s): s is { stage: TrackStage; at: Date } => !!s.at).map((s) => ({ stage: s.stage, at: s.at.toISOString() }));
  }

  private async driver(id: string): Promise<DriverRow | null> {
    const [row] = await this.db
      .select({
        name: users.name,
        phone: users.phone,
        vehicleType: driverProfiles.vehicleType,
        vehicleModel: driverProfiles.vehicleModel,
        plate: driverProfiles.plate,
        lastLat: driverProfiles.lastLat,
        lastLng: driverProfiles.lastLng,
        lastLocationAt: driverProfiles.lastLocationAt,
      })
      .from(users)
      .leftJoin(driverProfiles, eq(driverProfiles.userId, users.id))
      .where(eq(users.id, id));
    return row ? { ...row, vehicleType: row.vehicleType ?? null } : null;
  }

  private async smsOn() {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, 'dispatch') });
    const parsed = dispatchSettingsSchema.safeParse({ ...DEFAULT_DISPATCH_SETTINGS, ...((row?.value as object) ?? {}) });
    return parsed.success ? parsed.data.trackingSms : DEFAULT_DISPATCH_SETTINGS.trackingSms;
  }
}
