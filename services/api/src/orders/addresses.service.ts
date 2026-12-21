import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, inArray, isNull, notInArray, or, sql } from 'drizzle-orm';
import { AddressInput, handlingClash, HandlingOption, OrderStatus, PhotoView, ShopHours } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { DB, Db } from '../db/database';
import { auditLog, orders, photos, pickupAddresses } from '../db/schema';
import { FeaturesService } from '../features/features.service';
import { PricingService, zoneSummary } from '../pricing/pricing.service';
import { PhotosService } from '../photos/photos.service';

type AddressRow = typeof pickupAddresses.$inferSelect;

/** Orders still on their way or coming back: their pickup address can't be deleted. */
const DONE: OrderStatus[] = ['delivered', 'returned', 'cancelled'];

/** What an order copies from its pickup address when it is made. */
export interface PickupSnapshot {
  lat: number;
  lng: number;
  details: string | null;
  addressId: string | null;
  label: string | null;
  note: string | null;
  phone: string | null;
  hours: ShopHours;
  handling: HandlingOption[];
}

/**
 * A shop's saved pickup places (up to three, like Presto). With the shop's "shopAddresses"
 * switch off, the old rules hold: no limit, any address can be deleted.
 */
@Injectable()
export class AddressesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly pricing: PricingService,
    private readonly photos: PhotosService,
    private readonly features: FeaturesService,
  ) {}

  async list(sellerId: string) {
    const ctx = await this.pricing.context();
    const rows = await this.db.query.pickupAddresses.findMany({
      where: eq(pickupAddresses.sellerId, sellerId),
      orderBy: (a, { desc: d, asc: a2 }) => [d(a.isDefault), a2(a.createdAt)],
    });
    const fronts = await this.storefronts(rows);
    const limit = (await this.features.settings()).numbers.maxAddresses;
    return rows.map((a) => this.view(a, zoneSummary(this.pricing.zoneAt(ctx, a)), fronts.get(a.id) ?? null, limit));
  }

  async one(sellerId: string, id: string) {
    const list = await this.list(sellerId);
    const found = list.find((a) => a.id === id);
    if (!found) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return found;
  }

  /**
   * Adds an address, or edits one. A field the request leaves out keeps its value, so an older
   * app that knows only the name, pin and details never wipes the newer fields. Orders already
   * made keep their own copy and never change.
   */
  async save(sellerId: string, input: AddressInput, id?: string, actorId = sellerId) {
    const ctx = await this.pricing.context();
    if (!this.pricing.zoneAt(ctx, input)) throw new ApiError('outside_service_area', HttpStatus.UNPROCESSABLE_ENTITY);
    if (input.handling && handlingClash(input.handling)) throw new ApiError('handling_clash', HttpStatus.UNPROCESSABLE_ENTITY);
    const rules = await this.features.on('shopAddresses', sellerId);
    const { maxAddresses } = (await this.features.settings()).numbers;

    const saved = await this.db.transaction(async (tx) => {
      // One shop's address changes run one at a time, so two adds at once can't pass the limit.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('addresses:' || ${sellerId}))`);
      const count = await tx.$count(pickupAddresses, eq(pickupAddresses.sellerId, sellerId));
      if (!id && rules && count >= maxAddresses) throw new ApiError('address_limit', HttpStatus.CONFLICT, { max: maxAddresses });
      const isDefault = input.isDefault ?? (id ? undefined : count === 0);
      if (isDefault) await tx.update(pickupAddresses).set({ isDefault: false }).where(eq(pickupAddresses.sellerId, sellerId));

      const values: Partial<AddressRow> = { label: input.label, lat: input.lat, lng: input.lng, details: input.details ?? null };
      if (isDefault !== undefined) values.isDefault = isDefault;
      if (input.building !== undefined) values.building = input.building || null;
      if (input.note !== undefined) values.note = input.note || null;
      if (input.phone !== undefined) values.phone = input.phone;
      if (input.hours !== undefined) values.hours = input.hours;
      if (input.handling !== undefined) values.handling = input.handling;
      if (input.storefrontPhotoId !== undefined) values.storefrontPhotoId = input.storefrontPhotoId;

      let row: AddressRow | undefined;
      if (id) {
        [row] = await tx
          .update(pickupAddresses)
          .set({ ...values, updatedAt: new Date() })
          .where(and(eq(pickupAddresses.id, id), eq(pickupAddresses.sellerId, sellerId)))
          .returning();
        if (!row) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
      } else {
        [row] = await tx
          .insert(pickupAddresses)
          .values({ sellerId, label: input.label, lat: input.lat, lng: input.lng, ...values, isDefault: !!isDefault })
          .returning();
      }

      if (input.storefrontPhotoId !== undefined) {
        // The old storefront goes back to the clean-up; the new one must be this shop's own, unused photo.
        await tx.update(photos).set({ addressId: null }).where(and(eq(photos.addressId, row.id), input.storefrontPhotoId ? sql`${photos.id} <> ${input.storefrontPhotoId}` : undefined));
        if (input.storefrontPhotoId) {
          const [ok] = await tx
            .update(photos)
            .set({ addressId: row.id })
            .where(
              and(
                eq(photos.id, input.storefrontPhotoId),
                eq(photos.kind, 'storefront'),
                isNull(photos.orderId),
                or(eq(photos.uploadedBy, actorId), eq(photos.uploadedBy, sellerId)),
                or(isNull(photos.addressId), eq(photos.addressId, row.id)),
              ),
            )
            .returning({ id: photos.id });
          if (!ok) throw new ApiError('invalid_photo', HttpStatus.UNPROCESSABLE_ENTITY);
        }
      }
      if (actorId !== sellerId) {
        await tx.insert(auditLog).values({ actorId, action: id ? 'address.update' : 'address.create', targetId: row.id, data: { sellerId, ...input } });
      }
      return row;
    });
    return this.one(sellerId, saved.id);
  }

  async makeDefault(sellerId: string, id: string, actorId = sellerId) {
    await this.db.transaction(async (tx) => {
      const [found] = await tx.select({ id: pickupAddresses.id }).from(pickupAddresses).where(and(eq(pickupAddresses.id, id), eq(pickupAddresses.sellerId, sellerId)));
      if (!found) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
      await tx.update(pickupAddresses).set({ isDefault: sql`${pickupAddresses.id} = ${id}` }).where(eq(pickupAddresses.sellerId, sellerId));
      if (actorId !== sellerId) await tx.insert(auditLog).values({ actorId, action: 'address.default', targetId: id, data: { sellerId } });
    });
    return this.list(sellerId);
  }

  async remove(sellerId: string, id: string, actorId = sellerId) {
    const rules = await this.features.on('shopAddresses', sellerId);
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('addresses:' || ${sellerId}))`);
      const all = await tx.select({ id: pickupAddresses.id, isDefault: pickupAddresses.isDefault }).from(pickupAddresses).where(eq(pickupAddresses.sellerId, sellerId));
      const row = all.find((a) => a.id === id);
      if (!row) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
      if (rules) {
        if (all.length === 1) throw new ApiError('last_address', HttpStatus.CONFLICT);
        const busy = await tx.$count(orders, and(eq(orders.pickupAddressId, id), notInArray(orders.status, DONE)));
        if (busy) throw new ApiError('address_in_use', HttpStatus.CONFLICT);
      }
      await tx.delete(pickupAddresses).where(eq(pickupAddresses.id, id));
      if (row.isDefault) {
        const [next] = await tx.select({ id: pickupAddresses.id }).from(pickupAddresses).where(eq(pickupAddresses.sellerId, sellerId)).orderBy(asc(pickupAddresses.createdAt)).limit(1);
        if (next) await tx.update(pickupAddresses).set({ isDefault: true }).where(eq(pickupAddresses.id, next.id));
      }
      if (actorId !== sellerId) await tx.insert(auditLog).values({ actorId, action: 'address.delete', targetId: id, data: { sellerId } });
    });
  }

  /** The pickup for a new order: a saved address, copied as it is now, or a one-off pin. */
  async snapshot(sellerId: string, pickup: { addressId?: string; point?: { lat: number; lng: number }; details?: string }): Promise<PickupSnapshot> {
    if (pickup.addressId) {
      const a = await this.db.query.pickupAddresses.findFirst({
        where: and(eq(pickupAddresses.id, pickup.addressId), eq(pickupAddresses.sellerId, sellerId)),
      });
      if (!a) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
      return {
        lat: a.lat,
        lng: a.lng,
        details: pickup.details ?? a.details,
        addressId: a.id,
        label: a.label,
        note: a.note,
        phone: a.phone,
        hours: a.hours,
        handling: a.handling,
      };
    }
    return { ...pickup.point!, details: pickup.details ?? null, addressId: null, label: null, note: null, phone: null, hours: [], handling: [] };
  }

  private async storefronts(rows: AddressRow[]): Promise<Map<string, PhotoView>> {
    const ids = rows.map((r) => r.storefrontPhotoId).filter((x): x is string => !!x);
    const out = new Map<string, PhotoView>();
    if (!ids.length) return out;
    const found = await this.db.select().from(photos).where(inArray(photos.id, ids));
    for (const r of rows) {
      const p = found.find((f) => f.id === r.storefrontPhotoId);
      if (p) out.set(r.id, this.photos.view(p));
    }
    return out;
  }

  private view(a: AddressRow, zone: ReturnType<typeof zoneSummary>, storefront: PhotoView | null, limit: number) {
    return {
      id: a.id,
      label: a.label,
      lat: a.lat,
      lng: a.lng,
      details: a.details,
      isDefault: a.isDefault,
      zone,
      building: a.building,
      note: a.note,
      phone: a.phone,
      hours: a.hours,
      handling: a.handling,
      storefront,
      /** The most a shop may save, for the app to grey out "add". */
      limit,
    };
  }
}
