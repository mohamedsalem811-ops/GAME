import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { eq, inArray } from 'drizzle-orm';
import { FeatureFlags, FeatureKey, FeatureSettings, featureFlags, featureOn, mergeFeatureSettings } from '@wasly/shared';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, users } from '../db/schema';
import { ApiError } from '../common/api-error';

const KEY = 'features';
/** A switch flipped in Settings reaches every request within this long. */
const CACHE_MS = 15_000;

/** The next build's feature switches and numbers. Only the super admin changes them. */
@Injectable()
export class FeaturesService {
  private cached: { at: number; value: FeatureSettings } | null = null;

  constructor(@Inject(DB) private readonly db: Db) {}

  async settings(): Promise<FeatureSettings> {
    if (this.cached && Date.now() - this.cached.at < CACHE_MS) return this.cached.value;
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, KEY) });
    const value = mergeFeatureSettings(row?.value);
    this.cached = { at: Date.now(), value };
    return value;
  }

  /** The settings, with the names of the chosen shops and drivers for the dashboard. */
  async view() {
    const settings = await this.settings();
    const ids = [...new Set(Object.values(settings.switches).flatMap((s) => s.chosen))];
    const people = ids.length
      ? await this.db.select({ id: users.id, name: users.name, phone: users.phone, role: users.role }).from(users).where(inArray(users.id, ids))
      : [];
    return { ...settings, people };
  }

  async person(phone: string) {
    const [u] = await this.db.select({ id: users.id, name: users.name, phone: users.phone, role: users.role }).from(users).where(eq(users.phone, phone)).limit(1);
    return u && (u.role === 'seller' || u.role === 'driver') ? u : null;
  }

  async update(actorId: string, value: FeatureSettings): Promise<FeatureSettings> {
    const ids = [...new Set(Object.values(value.switches).flatMap((s) => s.chosen))];
    if (ids.length) {
      const found = await this.db.select({ id: users.id, role: users.role }).from(users).where(inArray(users.id, ids));
      // Only shops and drivers can be chosen: a staff id on the list would never match anyone.
      if (found.length !== ids.length || found.some((u) => u.role !== 'seller' && u.role !== 'driver')) {
        throw new ApiError('invalid_input', HttpStatus.BAD_REQUEST);
      }
    }
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: KEY, value, updatedBy: actorId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actorId, updatedAt: new Date() } });
      await tx.insert(auditLog).values({ actorId, action: 'settings.features', data: value });
    });
    this.cached = { at: Date.now(), value };
    return value;
  }

  async on(feature: FeatureKey, userId?: string | null): Promise<boolean> {
    return featureOn(await this.settings(), feature, userId);
  }

  /** Refuses with feature_off when the feature is off for this user. */
  async require(feature: FeatureKey, userId?: string | null): Promise<void> {
    if (!(await this.on(feature, userId))) throw new ApiError('feature_off', HttpStatus.FORBIDDEN);
  }

  async flags(userId?: string | null): Promise<FeatureFlags> {
    return featureFlags(await this.settings(), userId);
  }
}
