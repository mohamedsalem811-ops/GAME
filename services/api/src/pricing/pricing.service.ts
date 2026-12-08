import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, or, sql } from 'drizzle-orm';
import {
  allowedVehicles,
  applyPriceChange,
  countPriceChanges,
  DEFAULT_PRICE_RULE,
  DEFAULT_PRICING_SETTINGS,
  FeePayer,
  findZone,
  LatLng,
  lookupPrice,
  ParcelSize,
  PaymentMethod,
  polygonCentroid,
  PriceChange,
  PriceEntry,
  PriceRule,
  priceRuleSchema,
  PricingSettings,
  pricingSettingsSchema,
  quote,
  SellerDeal,
  suggestVehicle,
  VEHICLE_TYPES,
  VehicleQuote,
  VehicleType,
  ZoneInput,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, OrderRow, orders, sellerProfiles, zonePrices, ZoneRow, zones } from '../db/schema';
import { draftPrices, draftZones } from './tripoli-draft';

const PRICING_KEY = 'pricing';
const PRICE_RULE_KEY = 'price_rule';

export interface PriceContext {
  zones: ZoneRow[];
  table: PriceEntry[];
  settings: PricingSettings;
}

export interface QuoteParams {
  pickupZoneId: string;
  dropZoneId: string;
  size: ParcelSize;
  weightKg: number;
  pieces: number;
  paymentMethod: PaymentMethod;
  feePayer: FeePayer;
  goodsAmount: number;
  deal?: SellerDeal | null;
}

export const zoneSummary = (z: ZoneRow | null) => (z ? { id: z.id, nameAr: z.nameAr, nameEn: z.nameEn } : null);

@Injectable()
export class PricingService {
  constructor(@Inject(DB) private readonly db: Db) {}

  /** Zones, prices and settings are small; they are read fresh for each quote so edits apply at once. */
  async context(): Promise<PriceContext> {
    const [zoneRows, priceRows, settings] = await Promise.all([
      this.db.select().from(zones).orderBy(asc(zones.sortOrder)),
      this.db.select().from(zonePrices),
      this.settings(),
    ]);
    return { zones: zoneRows, table: priceRows, settings };
  }

  async settings(): Promise<PricingSettings> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, PRICING_KEY) });
    const parsed = pricingSettingsSchema.safeParse({ ...DEFAULT_PRICING_SETTINGS, ...((row?.value as object) ?? {}) });
    return parsed.success ? parsed.data : DEFAULT_PRICING_SETTINGS;
  }

  async updateSettings(actorId: string, value: PricingSettings): Promise<PricingSettings> {
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: PRICING_KEY, value, updatedBy: actorId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actorId, updatedAt: new Date() } });
      await tx.insert(auditLog).values({ actorId, action: 'settings.pricing', data: value });
    });
    return value;
  }

  zoneAt(ctx: PriceContext, point: LatLng): ZoneRow | null {
    return findZone(point, ctx.zones);
  }

  /** A quote for every vehicle; vehicles too small for the parcel or without a price are marked unavailable. */
  quoteAll(ctx: PriceContext, p: QuoteParams): { suggested: VehicleType; vehicles: VehicleQuote[] } {
    const allowed = allowedVehicles(p.size, p.weightKg, p.pieces);
    const vehicles = VEHICLE_TYPES.map((vehicle) => {
      const base = lookupPrice(ctx.table, p.pickupZoneId, p.dropZoneId, vehicle);
      if (base === null || !allowed.includes(vehicle)) return { vehicle, available: false, quote: null };
      return {
        vehicle,
        available: true,
        quote: quote({
          basePrice: base,
          paymentMethod: p.paymentMethod,
          feePayer: p.feePayer,
          goodsAmount: p.goodsAmount,
          settings: ctx.settings,
          deal: p.deal,
        }),
      };
    });
    return { suggested: suggestVehicle(p.size, p.weightKg, p.pieces), vehicles };
  }

  /** The order's price for its chosen vehicle with a new drop-off zone, with the seller's deal; null when none. */
  async quoteForOrder(ctx: PriceContext, o: OrderRow, dropZoneId: string) {
    const profile = await this.db.query.sellerProfiles.findFirst({ where: eq(sellerProfiles.userId, o.sellerId) });
    const { vehicles } = this.quoteAll(ctx, {
      pickupZoneId: o.pickupZoneId,
      dropZoneId,
      size: o.parcelSize,
      weightKg: o.weightKg,
      pieces: o.pieces,
      paymentMethod: o.paymentMethod,
      feePayer: o.feePayer,
      goodsAmount: o.goodsAmount,
      deal: profile?.deal ?? null,
    });
    const chosen = vehicles.find((v) => v.vehicle === o.vehicle);
    return chosen?.available ? chosen.quote : null;
  }

  /* ---- Zones ---- */

  async createZone(actorId: string, input: Required<ZoneInput>) {
    const [row] = await this.db.insert(zones).values(input).returning();
    await this.audit(actorId, 'zone.create', row.id, { nameEn: row.nameEn });
    return row;
  }

  async updateZone(actorId: string, id: string, input: Partial<ZoneInput>) {
    const [row] = await this.db.update(zones).set({ ...input, updatedAt: new Date() }).where(eq(zones.id, id)).returning();
    if (!row) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    await this.audit(actorId, 'zone.update', id, input);
    return row;
  }

  /** A zone that orders already use is switched off instead of deleted, so their history stays intact. */
  async deleteZone(actorId: string, id: string) {
    const used = await this.db.query.orders.findFirst({
      where: or(eq(orders.pickupZoneId, id), eq(orders.dropZoneId, id)),
      columns: { id: true },
    });
    if (used) {
      await this.updateZone(actorId, id, { active: false });
      return { deleted: false, deactivated: true };
    }
    const [row] = await this.db.delete(zones).where(eq(zones.id, id)).returning({ id: zones.id });
    if (!row) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    await this.audit(actorId, 'zone.delete', id);
    return { deleted: true, deactivated: false };
  }

  /**
   * Draws the Tripoli draft. With `replace`, the zones and prices already
   * there are swapped for a fresh draft, but only while no order uses a zone.
   */
  async loadDraft(actorId: string, replace = false) {
    return this.db.transaction(async (tx) => {
      const existing = await tx.select({ id: zones.id }).from(zones).limit(1);
      if (existing.length && !replace) throw new ApiError('zones_exist', HttpStatus.CONFLICT);
      if (existing.length) {
        const used = await tx.select({ id: orders.id }).from(orders).limit(1);
        if (used.length) throw new ApiError('zones_in_use', HttpStatus.CONFLICT);
        // Prices go with their zones (on delete cascade).
        await tx.delete(zones);
      }
      const rows = await tx.insert(zones).values(draftZones()).returning();
      await tx.insert(zonePrices).values(draftPrices(rows.sort((a, b) => a.sortOrder - b.sortOrder)).map((e) => ({ ...e, updatedBy: actorId })));
      await tx.insert(auditLog).values({ actorId, action: 'zones.load_draft', data: { zones: rows.length, replaced: !!existing.length } });
      return rows.length;
    });
  }

  /* ---- Prices ---- */

  async updatePrices(
    actorId: string,
    entries: { fromZoneId: string; toZoneId: string; vehicle: VehicleType; price: number | null; bothWays: boolean }[],
  ) {
    await this.db.transaction(async (tx) => {
      for (const e of entries) {
        const pairs: [string, string][] = [[e.fromZoneId, e.toZoneId]];
        if (e.bothWays && e.fromZoneId !== e.toZoneId) pairs.push([e.toZoneId, e.fromZoneId]);
        for (const [from, to] of pairs) {
          const where = and(eq(zonePrices.fromZoneId, from), eq(zonePrices.toZoneId, to), eq(zonePrices.vehicle, e.vehicle));
          if (e.price === null) {
            await tx.delete(zonePrices).where(where);
          } else {
            await tx
              .insert(zonePrices)
              .values({ fromZoneId: from, toZoneId: to, vehicle: e.vehicle, price: e.price, updatedBy: actorId })
              .onConflictDoUpdate({
                target: [zonePrices.fromZoneId, zonePrices.toZoneId, zonePrices.vehicle],
                set: { price: e.price, updatedBy: actorId, updatedAt: new Date() },
              });
          }
        }
      }
      await tx.insert(auditLog).values({ actorId, action: 'prices.update', data: { count: entries.length, entries: entries.slice(0, 50) } });
    });
  }

  /* ---- Changing many prices at once ---- */

  /** The rule last applied, or the draft's rule; the dashboard starts its form from it. */
  async priceRule(): Promise<PriceRule> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, PRICE_RULE_KEY) });
    const parsed = priceRuleSchema.safeParse(row?.value);
    return parsed.success ? parsed.data : DEFAULT_PRICE_RULE;
  }

  /**
   * Applies a rule or a percent to the price table, between active zones.
   * The dashboard previews the same change with the same shared function.
   */
  async changePrices(actorId: string, change: PriceChange): Promise<{ changed: number }> {
    return this.db.transaction(async (tx) => {
      const zoneRows = await tx.select().from(zones).where(eq(zones.active, true)).orderBy(asc(zones.sortOrder));
      const before = await tx.select().from(zonePrices);
      const centred = zoneRows.map((z) => ({ id: z.id, centre: polygonCentroid(z.polygon) }));
      const after = applyPriceChange(before, centred, change);

      const k = (e: PriceEntry) => `${e.fromZoneId}|${e.toZoneId}|${e.vehicle}`;
      const next = new Map(after.map((e) => [k(e), e]));
      const gone = before.filter((e) => !next.has(k(e))).map((e) => e.id);
      const old = new Map(before.map((e) => [k(e), e.price]));
      const upserts = after.filter((e) => old.get(k(e)) !== e.price);

      for (let i = 0; i < gone.length; i += 500) await tx.delete(zonePrices).where(inArray(zonePrices.id, gone.slice(i, i + 500)));
      for (let i = 0; i < upserts.length; i += 500) {
        await tx
          .insert(zonePrices)
          .values(upserts.slice(i, i + 500).map((e) => ({ fromZoneId: e.fromZoneId, toZoneId: e.toZoneId, vehicle: e.vehicle, price: e.price, updatedBy: actorId })))
          .onConflictDoUpdate({
            target: [zonePrices.fromZoneId, zonePrices.toZoneId, zonePrices.vehicle],
            set: { price: sql`excluded.price`, updatedBy: actorId, updatedAt: new Date() },
          });
      }
      if (change.kind === 'rule') {
        await tx
          .insert(appSettings)
          .values({ key: PRICE_RULE_KEY, value: change.rule, updatedBy: actorId })
          .onConflictDoUpdate({ target: appSettings.key, set: { value: change.rule, updatedBy: actorId, updatedAt: new Date() } });
      }
      const changed = countPriceChanges(before, after, centred.map((z) => z.id));
      await tx.insert(auditLog).values({ actorId, action: 'prices.change', data: { ...change, changed } });
      return { changed };
    });
  }

  private async audit(actorId: string, action: string, targetId?: string, data?: unknown) {
    await this.db.insert(auditLog).values({ actorId, action, targetId, data: data as object });
  }
}
