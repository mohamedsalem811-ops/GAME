import { Inject, Injectable, Logger } from '@nestjs/common';
import { and, eq, isNull, ne } from 'drizzle-orm';
import { APP_CONFIG, AppConfig } from '../config';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { orders } from '../db/schema';

const CACHE_DAYS = 30;
const TIMEOUT_MS = 5000;

/** The parts of Google's answer we read. */
interface GeocodeAnswer {
  status: string;
  results?: { address_components: { long_name: string; types: string[] }[] }[];
}

/**
 * Turns a pin into a short street name ("شارع عمر المختار، الظهرة") with Google's Geocoding API,
 * using the server key. Answers are kept for 30 days per ~10 m square, so a busy street costs
 * one lookup a month. Without the key, or when Google fails, it quietly returns null.
 */
@Injectable()
export class GeocodeService {
  private readonly log = new Logger('Geocode');
  /** Swapped in tests. */
  fetchImpl: typeof fetch = fetch;

  constructor(
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(KV_STORE) private readonly kv: KvStore,
    @Inject(DB) private readonly db: Db,
  ) {}

  async streetName(lat: number, lng: number): Promise<string | null> {
    const key = this.config.GOOGLE_MAPS_API_KEY;
    if (!key) return null;
    const cacheKey = `geo:street:${lat.toFixed(4)},${lng.toFixed(4)}`;
    const cached = await this.kv.get(cacheKey);
    if (cached !== null) return cached || null;
    try {
      const url = `https://maps.googleapis.com/maps/api/geocode/json?latlng=${lat},${lng}&language=ar&result_type=street_address|route|neighborhood|sublocality&key=${key}`;
      const res = await this.fetchImpl(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
      const body = (await res.json()) as GeocodeAnswer;
      if (body.status !== 'OK' && body.status !== 'ZERO_RESULTS') {
        this.log.warn(`Google geocoding answered ${body.status}`);
        return null;
      }
      const name = shortName(body);
      await this.kv.set(cacheKey, name ?? '', CACHE_DAYS * 86_400);
      return name;
    } catch (e) {
      this.log.warn(`Google geocoding failed: ${(e as Error).message}`);
      return null;
    }
  }

  /**
   * Fills the order's drop-off area with the street name, only while nobody has written one.
   * Runs after the answer is sent: a slow Google never slows an order down.
   */
  fillDropArea(orderId: string, lat: number | null, lng: number | null) {
    if (lat == null || lng == null || !this.config.GOOGLE_MAPS_API_KEY) return;
    void this.streetName(lat, lng)
      .then((name) => (name ? this.db.update(orders).set({ dropArea: name }).where(and(eq(orders.id, orderId), isNull(orders.dropArea), ne(orders.recipientPhone, 'erased'))) : undefined))
      .catch(() => undefined);
  }
}

/** "street، neighbourhood" from the first useful result. */
export function shortName(answer: GeocodeAnswer): string | null {
  const parts = answer.results?.[0]?.address_components ?? [];
  const find = (...types: string[]) => parts.find((p) => types.some((t) => p.types.includes(t)))?.long_name;
  const route = find('route');
  const area = find('neighborhood', 'sublocality', 'sublocality_level_1', 'locality');
  const name = [route && !/^unnamed/i.test(route) ? route : null, area].filter(Boolean).join('، ');
  return name ? name.slice(0, 120) : null;
}
