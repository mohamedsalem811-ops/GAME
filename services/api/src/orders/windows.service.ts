import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { CalculationMethod, Coordinates, Madhab, PrayerTimes } from 'adhan';
import {
  buildWindowChoices,
  pickWindow,
  shopNextOpening,
  shopOpenAt,
  tripoliYmd,
  type DayPrayers,
  type OrderWindow,
  type ShopHours,
  type WindowChoice,
  type WindowChoices,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { DB, Db } from '../db/database';
import { orderOffers, orders, pickupAddresses } from '../db/schema';
import { FeaturesService } from '../features/features.service';
import { PushService } from '../push/push.service';
import { recordEvent } from './events';

type OrderRow = typeof orders.$inferSelect;

/** Tripoli, for the prayer times. */
const TRIPOLI = new Coordinates(32.8872, 13.1913);
const MIN = 60_000;

/**
 * Delivery windows: the customer (or the shop) says when they will be home. The order is held
 * and goes to drivers a set lead time before the window opens. Prayer times are worked out here,
 * for each day, with the offset in Settings so they match the local timetable.
 */
@Injectable()
export class WindowsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly features: FeaturesService,
    private readonly push: PushService,
  ) {}

  /** Asr, maghrib and isha for the Tripoli day of `at` plus `days`, moved by the offset. */
  prayers(at: Date, days: number, offsetMinutes: number): DayPrayers {
    const { y, m, d } = tripoliYmd(at, days);
    const params = CalculationMethod.Egyptian();
    params.madhab = Madhab.Shafi;
    // adhan reads the calendar day from the date's own fields.
    const p = new PrayerTimes(TRIPOLI, new Date(y, m - 1, d), params);
    const move = (t: Date) => new Date(t.getTime() + offsetMinutes * MIN);
    return { asr: move(p.asr), maghrib: move(p.maghrib), isha: move(p.isha) };
  }

  async on(sellerId: string) {
    return this.features.on('deliveryWindows', sellerId);
  }

  /** The shop's opening hours for the order's pickup, while the shop-hours switch is on. */
  private async hours(o: Pick<OrderRow, 'sellerId' | 'pickupAddressId'>): Promise<ShopHours> {
    if (!o.pickupAddressId || !(await this.features.on('shopHours', o.sellerId))) return [];
    const a = await this.db.query.pickupAddresses.findFirst({ where: eq(pickupAddresses.id, o.pickupAddressId), columns: { hours: true } });
    return a?.hours ?? [];
  }

  async choicesFor(hours: ShopHours, now = new Date()): Promise<WindowChoices> {
    const { numbers } = await this.features.settings();
    return buildWindowChoices({
      now,
      today: this.prayers(now, 0, numbers.prayerOffsetMinutes),
      tomorrow: this.prayers(now, 1, numbers.prayerOffsetMinutes),
      hours,
      leadMinutes: numbers.windowLeadMinutes,
    });
  }

  /** What the customer can choose on this order now: null while the switch is off or once a driver has it. */
  async choices(o: OrderRow, now = new Date()): Promise<WindowChoices | null> {
    if (!this.changeable(o) || !(await this.on(o.sellerId))) return null;
    return this.choicesFor(await this.hours(o), now);
  }

  changeable(o: Pick<OrderRow, 'status' | 'driverId'>) {
    return ['awaiting_location', 'pending'].includes(o.status) && !o.driverId;
  }

  view(o: Pick<OrderRow, 'windowKind' | 'windowStart' | 'windowEnd' | 'windowBy'>): OrderWindow | null {
    if (!o.windowKind || !o.windowStart || !o.windowEnd) return null;
    return { kind: o.windowKind, start: o.windowStart.toISOString(), end: o.windowEnd.toISOString(), by: o.windowBy ?? 'customer' };
  }

  /**
   * The order's window and hold for a choice, at `now`. The hold is the later of the shop's
   * opening (when it is closed) and the window's start less the lead time.
   */
  async resolve(input: { sellerId: string; pickupAddressId: string | null; hours?: ShopHours }, choice: WindowChoice, now = new Date()) {
    const hours = input.hours ?? (await this.hours(input as OrderRow));
    const w = pickWindow(await this.choicesFor(hours, now), choice);
    if (w === undefined) throw new ApiError('invalid_input', HttpStatus.UNPROCESSABLE_ENTITY, { field: 'window' });
    const shopHold = hours.length && !shopOpenAt(hours, now) ? shopNextOpening(hours, now) : null;
    if (!w) return { window: null, readyFrom: shopHold };
    const { numbers } = await this.features.settings();
    const fromWindow = new Date(new Date(w.start).getTime() - numbers.windowLeadMinutes * MIN);
    const readyFrom = shopHold && shopHold > fromWindow ? shopHold : fromWindow > now ? fromWindow : null;
    return { window: w, readyFrom };
  }

  /** The customer or the shop chooses (or changes) the window, until a driver is assigned. */
  async apply(o: OrderRow, choice: WindowChoice, by: 'shop' | 'customer', actorId: string | null, now = new Date()) {
    if (!(await this.on(o.sellerId))) throw new ApiError('feature_off', HttpStatus.FORBIDDEN);
    if (!this.changeable(o)) throw new ApiError('window_locked', HttpStatus.CONFLICT);
    const { window: w, readyFrom } = await this.resolve(o, choice, now);
    const [updated] = await this.db
      .update(orders)
      .set({
        windowKind: w?.kind ?? null,
        windowStart: w ? new Date(w.start) : null,
        windowEnd: w ? new Date(w.end) : null,
        windowBy: w ? by : null,
        readyFrom,
        updatedAt: now,
      })
      // A driver may have accepted a moment ago: then the time is fixed.
      .where(and(eq(orders.id, o.id), inArray(orders.status, ['awaiting_location', 'pending']), isNull(orders.driverId)))
      .returning();
    if (!updated) throw new ApiError('window_locked', HttpStatus.CONFLICT);
    // Moved to later while a driver is looking at the offer: take the offer back.
    if (readyFrom) {
      await this.db
        .update(orderOffers)
        .set({ status: 'withdrawn', respondedAt: now })
        .where(and(eq(orderOffers.orderId, o.id), eq(orderOffers.status, 'open')));
    }
    await recordEvent(this.db, o.id, 'window', actorId, w ? { kind: w.kind, start: w.start, end: w.end, by } : { kind: null, by }, now);
    if (w && by === 'customer') {
      const { numbers } = await this.features.settings();
      this.push.windowChosen(o.sellerId, updated, w, new Date(new Date(w.start).getTime() - numbers.windowLeadMinutes * MIN));
    }
    return this.view(updated);
  }
}
