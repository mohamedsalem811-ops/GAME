import { HttpStatus, Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { DoorTipView, LatLng, PlaceChoice, PlaceHint } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { APP_CONFIG, type AppConfig } from '../config';
import { DB, Db } from '../db/database';
import { doorTips, phoneShops, savedPlaces } from '../db/schema';
import { FeaturesService } from '../features/features.service';
import { KV_STORE, KvStore } from '../common/kv-store';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type PlaceRow = typeof savedPlaces.$inferSelect;

/**
 * The customer's saved doors, by phone number, for orders from any shop.
 * Three rules keep a home address safe:
 *  - nothing is saved without the customer's tick on the pin page;
 *  - only the link in Wasly's own text (it carries a key the shop never gets) can save or use a place;
 *  - a shop gets the area name only, and only a shop that has delivered to the phone before
 *    may send straight to its one saved place.
 */
@Injectable()
export class PlacesService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(PlacesService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(KV_STORE) private readonly kv: KvStore,
    private readonly features: FeaturesService,
  ) {}

  onModuleInit() {
    if (this.config.NODE_ENV === 'test') return;
    const run = async () => {
      // One server does the daily clean-up.
      if ((await this.kv.incr('places-cleanup:lock', 23 * 3600)) !== 1) return;
      const n = await this.cleanup();
      if (n) this.log.log(`deleted ${n} saved places unused for a long time`);
    };
    setTimeout(() => run().catch((e) => this.log.error(`places clean-up failed: ${e}`)), 90_000).unref();
    this.timer = setInterval(() => run().catch((e) => this.log.error(`places clean-up failed: ${e}`)), 6 * 3600_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /* ---- The key in Wasly's own text message ---- */

  key(locationToken: string) {
    return createHmac('sha256', this.config.JWT_ACCESS_SECRET).update(`place:${locationToken}`).digest('base64url').slice(0, 16);
  }

  keyOk(locationToken: string, k?: string | null) {
    if (!k) return false;
    const a = Buffer.from(this.key(locationToken));
    const b = Buffer.from(k);
    return a.length === b.length && timingSafeEqual(a, b);
  }

  /** Wasly's pin link for the customer: with the key, so saved places work on it. */
  pinLink(locationToken: string) {
    return `${this.config.PUBLIC_TRACK_URL.replace(/\/$/, '')}/p/${locationToken}?k=${this.key(locationToken)}`;
  }

  /* ---- Reading ---- */

  private list(phone: string, tx: Tx | Db = this.db) {
    return tx.select().from(savedPlaces).where(eq(savedPlaces.phone, phone)).orderBy(desc(savedPlaces.lastUsedAt));
  }

  async on(sellerId: string) {
    return this.features.on('savedPlaces', sellerId);
  }

  /** What the shop sees when it types the phone: the area of the most used place, never the point. */
  async hint(sellerId: string, phone: string): Promise<PlaceHint | null> {
    if (!(await this.on(sellerId))) return null;
    const places = await this.list(phone);
    if (!places.length) return null;
    return { area: places[0].area, verified: !!places[0].verifiedAt, count: places.length };
  }

  /** The one-tap buttons on the pin page: only through Wasly's own link. */
  async choices(sellerId: string, phone: string, locationToken: string, k?: string | null): Promise<PlaceChoice[]> {
    if (!this.keyOk(locationToken, k) || !(await this.on(sellerId))) return [];
    return (await this.list(phone)).map((p) => ({ id: p.id, name: p.name, area: p.area, verified: !!p.verifiedAt }));
  }

  /** The place to send to without waiting: one saved place, and a shop that has delivered to the phone. */
  async straightTo(sellerId: string, phone: string): Promise<PlaceRow | null> {
    if (!(await this.on(sellerId))) return null;
    const places = await this.list(phone);
    if (places.length !== 1) return null;
    const known = await this.db.query.phoneShops.findFirst({ where: and(eq(phoneShops.phone, phone), eq(phoneShops.sellerId, sellerId)) });
    return known ? places[0] : null;
  }

  async get(phone: string, placeId: string) {
    const p = await this.db.query.savedPlaces.findFirst({ where: and(eq(savedPlaces.id, placeId), eq(savedPlaces.phone, phone)) });
    if (!p) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return p;
  }

  /* ---- Writing ---- */

  /** The customer ticked "save": a new place, or the same name moved. At most the set number per phone. */
  async save(phone: string, name: string, point: LatLng, extra: { zoneId: string | null; area: string | null; details: string | null }) {
    const { numbers } = await this.features.settings();
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'places:' + phone}))`);
      const mine = await this.list(phone, tx);
      const same = mine.find((p) => p.name === name);
      if (same) {
        const [u] = await tx
          .update(savedPlaces)
          .set({ lat: point.lat, lng: point.lng, ...extra, area: extra.area ?? same.area, verifiedAt: null, lastUsedAt: new Date(), consentAt: new Date() })
          .where(eq(savedPlaces.id, same.id))
          .returning();
        return u!;
      }
      if (mine.length >= numbers.placesPerPhone) throw new ApiError('places_limit', HttpStatus.CONFLICT, { max: numbers.placesPerPhone });
      const [p] = await tx.insert(savedPlaces).values({ phone, name, lat: point.lat, lng: point.lng, ...extra }).returning();
      return p!;
    });
  }

  async touch(placeId: string) {
    await this.db.update(savedPlaces).set({ lastUsedAt: new Date() }).where(eq(savedPlaces.id, placeId));
  }

  /** After a delivery: the shop now knows this phone; a drop close to the place verifies it. */
  async onDelivered(tx: Tx, o: { recipientPhone: string; sellerId: string; dropPlaceId: string | null }, gpsMeters?: number) {
    if (o.recipientPhone === 'erased') return;
    await tx.insert(phoneShops).values({ phone: o.recipientPhone, sellerId: o.sellerId }).onConflictDoNothing();
    if (!o.dropPlaceId) return;
    const { numbers } = await this.features.settings();
    const set: Partial<PlaceRow> = { lastUsedAt: new Date() };
    if (gpsMeters !== undefined && gpsMeters <= numbers.verifiedDoorMeters) set.verifiedAt = new Date();
    await tx.update(savedPlaces).set(set).where(eq(savedPlaces.id, o.dropPlaceId));
  }

  /* ---- Door tips ---- */

  async tips(placeId: string, limit = 5): Promise<DoorTipView[]> {
    const rows = await this.db.select().from(doorTips).where(eq(doorTips.placeId, placeId)).orderBy(desc(doorTips.createdAt)).limit(limit);
    return rows.map((t) => ({ id: t.id, text: t.text, at: t.createdAt.toISOString() }));
  }

  async addTip(placeId: string, driverId: string, orderId: string, text: string) {
    const [t] = await this.db.insert(doorTips).values({ placeId, driverId, orderId, text }).returning();
    return { id: t!.id, text: t!.text, at: t!.createdAt.toISOString() };
  }

  /* ---- Clean-up ---- */

  /** Places nobody used for the set months are deleted, with their tips. */
  async cleanup(now = new Date()) {
    const { numbers } = await this.features.settings();
    const before = new Date(now);
    before.setUTCMonth(before.getUTCMonth() - numbers.placesExpireMonths);
    const gone = await this.db.delete(savedPlaces).where(lt(savedPlaces.lastUsedAt, before)).returning({ id: savedPlaces.id });
    return gone.length;
  }

  /** Everything kept for a phone: its places (and tips with them). The list of shops goes too. */
  async forget(phone: string) {
    const gone = await this.db.delete(savedPlaces).where(eq(savedPlaces.phone, phone)).returning({ id: savedPlaces.id });
    await this.db.delete(phoneShops).where(eq(phoneShops.phone, phone));
    return gone.length;
  }

  async byIds(ids: string[]) {
    return ids.length ? this.db.select().from(savedPlaces).where(inArray(savedPlaces.id, ids)) : [];
  }
}
