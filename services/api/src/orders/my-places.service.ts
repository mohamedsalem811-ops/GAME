import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';
import { randomBytes } from 'node:crypto';
import type { z } from 'zod';
import { MY_PLACES_SESSION_MINUTES, type LatLng, type MyPlaceView, type myPlaceUpdateSchema } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { doorTips, orders, savedPlaces } from '../db/schema';
import { OtpService } from '../auth/otp.service';
import { PricingService } from '../pricing/pricing.service';
import { PlacesService } from './places.service';

const OTP_NS = 'placesotp';
const sessionKey = (s: string) => `myplaces:${s}`;

/**
 * "مواقعي": the customer's own page for the places they saved. They open it with an SMS
 * code, or from Wasly's own pin link (it carries the key a shop never gets). Everything
 * here is theirs to rename, move or delete, down to deleting all of it.
 */
@Injectable()
export class MyPlacesService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV_STORE) private readonly kv: KvStore,
    private readonly otp: OtpService,
    private readonly pricing: PricingService,
    private readonly places: PlacesService,
  ) {}

  sendCode(phone: string) {
    return this.otp.request(phone, OTP_NS);
  }

  async signIn(body: { phone: string; code: string } | { token: string; k: string }) {
    let phone: string;
    if ('code' in body) {
      await this.otp.verify(body.phone, body.code, OTP_NS);
      phone = body.phone;
    } else {
      const row = await this.db.query.orders.findFirst({ where: eq(orders.locationToken, body.token), columns: { recipientPhone: true } });
      if (!row || row.recipientPhone === 'erased' || !this.places.keyOk(body.token, body.k)) throw new ApiError('forbidden', HttpStatus.FORBIDDEN);
      phone = row.recipientPhone;
    }
    const session = randomBytes(24).toString('base64url');
    await this.kv.set(sessionKey(session), phone, MY_PLACES_SESSION_MINUTES * 60);
    return { session, minutes: MY_PLACES_SESSION_MINUTES };
  }

  async phoneOf(session: string | undefined) {
    const phone = session && /^[A-Za-z0-9_-]{20,64}$/.test(session) ? await this.kv.get(sessionKey(session)) : null;
    if (!phone) throw new ApiError('unauthorized', HttpStatus.UNAUTHORIZED);
    return phone;
  }

  async list(phone: string): Promise<MyPlaceView[]> {
    const rows = await this.db.select().from(savedPlaces).where(eq(savedPlaces.phone, phone)).orderBy(desc(savedPlaces.lastUsedAt));
    const tips = rows.length
      ? await this.db
          .select()
          .from(doorTips)
          .where(inArray(doorTips.placeId, rows.map((r) => r.id)))
          .orderBy(desc(doorTips.createdAt))
      : [];
    return rows.map((p) => ({
      id: p.id,
      name: p.name,
      lat: p.lat,
      lng: p.lng,
      area: p.area,
      details: p.details,
      verified: !!p.verifiedAt,
      lastUsedAt: p.lastUsedAt.toISOString(),
      tips: tips.filter((t) => t.placeId === p.id).map((t) => ({ id: t.id, text: t.text, at: t.createdAt.toISOString() })),
    }));
  }

  async update(phone: string, id: string, body: z.output<typeof myPlaceUpdateSchema>) {
    const place = await this.places.get(phone, id);
    const set: Partial<typeof savedPlaces.$inferInsert> = {};
    if (body.name !== undefined && body.name !== place.name) {
      const clash = await this.db.query.savedPlaces.findFirst({ where: and(eq(savedPlaces.phone, phone), eq(savedPlaces.name, body.name)) });
      if (clash) throw new ApiError('place_name_taken', HttpStatus.CONFLICT);
      set.name = body.name;
    }
    if (body.details !== undefined) set.details = body.details || null;
    if (body.lat !== undefined && body.lng !== undefined) {
      const point: LatLng = { lat: body.lat, lng: body.lng };
      const zone = this.pricing.zoneAt(await this.pricing.context(), point);
      if (!zone) throw new ApiError('outside_service_area', HttpStatus.UNPROCESSABLE_ENTITY);
      // A moved door is not the door a driver stood at: it waits for the next delivery to be confirmed.
      Object.assign(set, { lat: point.lat, lng: point.lng, zoneId: zone.id, area: zone.nameAr, verifiedAt: null });
    }
    if (Object.keys(set).length) await this.db.update(savedPlaces).set(set).where(eq(savedPlaces.id, place.id));
    return (await this.list(phone)).find((p) => p.id === place.id)!;
  }

  async deleteTip(phone: string, id: string, tipId: string) {
    const place = await this.places.get(phone, id);
    await this.db.delete(doorTips).where(and(eq(doorTips.id, tipId), eq(doorTips.placeId, place.id)));
    return { ok: true };
  }

  async remove(phone: string, id: string) {
    const place = await this.places.get(phone, id);
    await this.db.delete(savedPlaces).where(eq(savedPlaces.id, place.id));
    return { ok: true };
  }

  /** Delete everything: the places, their tips, and the list of shops that have delivered to this phone. */
  async forgetAll(phone: string, session: string) {
    const places = await this.places.forget(phone);
    await this.kv.del(sessionKey(session));
    return { places };
  }
}
