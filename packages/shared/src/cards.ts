import { z } from 'zod';

/** A shop gets a card at each of these delivery counts. */
export const SHOP_MILESTONES = [100, 500, 1000] as const;
/** A driver gets a card at each of these (the first one is "أول توصيلة"). */
export const DRIVER_MILESTONES = [1, 50, 100, 250, 500, 1000] as const;
/** A five-star week needs at least this many ratings, all 5. */
export const STAR_WEEK_RATINGS = 10;
/** A month with no give-backs only counts for a driver who delivered at least this many. */
export const CLEAN_MONTH_DELIVERIES = 10;
/** The month's cards go out from this hour on the 1st, Tripoli time. */
export const MONTH_CARD_HOUR = 10;

export const CARD_KINDS = ['shop_month', 'shop_count', 'driver_count', 'driver_star_week', 'driver_clean_month'] as const;
export type CardKind = (typeof CARD_KINDS)[number];

/** A shop's month in numbers. Nothing about any customer. */
export interface ShopMonth {
  deliveries: number;
  /** % delivered on time; null with nothing to measure. */
  onTime: number | null;
  /** Average minutes from ready to delivered. */
  minutes: number | null;
  /** The three areas most delivered to, by name. */
  areas: { nameAr: string; nameEn: string }[];
  /** Average stars out of 5; null with no ratings. */
  stars: number | null;
  /** % change in deliveries from the month before; null when that month was too small to compare. */
  change: number | null;
}

export interface CardView {
  token: string;
  kind: CardKind;
  /** YYYY-MM for months, the Saturday (YYYY-MM-DD) for weeks, the count for counts. */
  period: string;
  /** The shop's name, or the driver's as they chose to show it. */
  name: string;
  /** For the count cards. */
  count: number | null;
  month: ShopMonth | null;
  /** When it was earned. */
  earnedAt: string;
}

export interface MyCards {
  cards: CardView[];
  /** Drivers: the card shows the full name, not the first name only. */
  fullName: boolean;
}

export const cardNameSchema = z.object({ fullName: z.boolean() });
export const monthSchema = z.string().regex(/^20\d{2}-(0[1-9]|1[0-2])$/);

/** The office's gallery for one month. */
export interface CardGallery {
  month: string;
  /** Every shop with enough deliveries, the most first. `token` is null when no card was made. */
  shops: { id: string; name: string | null; month: ShopMonth; token: string | null }[];
  /** Milestone cards earned in the month. */
  milestones: { userId: string; name: string | null; role: 'seller' | 'driver'; card: CardView }[];
  /** Where the pictures are served. */
  cardBase: string;
}

/** The month before (or after, with a positive step) YYYY-MM. */
export function shiftMonth(month: string, step: number): string {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + step, 1)).toISOString().slice(0, 7);
}

const MONTHS_AR = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
const MONTHS_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function monthName(month: string, lang: 'ar' | 'en'): string {
  const [y, m] = month.split('-').map(Number);
  return `${(lang === 'ar' ? MONTHS_AR : MONTHS_EN)[m - 1]} ${y}`;
}

/** The card's page on the tracking site: /s/… for shops, /d/… for drivers. The picture is at /card under it. */
export const cardPath = (c: Pick<CardView, 'kind' | 'token'>) => `/${c.kind.startsWith('shop') ? 's' : 'd'}/${c.token}`;

export function cardTitle(c: Pick<CardView, 'kind' | 'period' | 'count'>, lang: 'ar' | 'en'): string {
  const ar = lang === 'ar';
  switch (c.kind) {
    case 'shop_month':
      return ar ? `بطاقة شهر ${monthName(c.period, 'ar')}` : `${monthName(c.period, 'en')} card`;
    case 'shop_count':
    case 'driver_count':
      if (c.count === 1) return ar ? 'أول توصيلة' : 'First delivery';
      return ar ? `${deliveriesAr(c.count ?? 0)}` : `${c.count} deliveries`;
    case 'driver_star_week':
      return ar ? 'أسبوع النجوم الخمس' : 'Five-star week';
    case 'driver_clean_month':
      return ar ? 'شهر بدون إلغاء' : 'A month with no cancellations';
  }
}

/** 1 توصيلة، 2 توصيلتان، 3–10 توصيلات، 11+ توصيلة. */
export function deliveriesAr(n: number): string {
  const r = n % 100;
  if (n === 1) return 'توصيلة واحدة';
  if (n === 2) return 'توصيلتان';
  return `${n} ${r >= 3 && r <= 10 ? 'توصيلات' : 'توصيلة'}`;
}

/* ---- Demand ---- */

/** The forecast looks back this many weeks at the same weekday and hour. */
export const DEMAND_WEEKS = 4;
export const DEMAND_REFRESH_MINUTES = 10;

/** How strongly a zone is shaded, 0 (quiet) to 3 (busy), from the orders likely plus the orders waiting. */
export function demandLevel(expected: number, waiting: number): 0 | 1 | 2 | 3 {
  const n = expected + waiting;
  return n < 0.5 ? 0 : n < 2 ? 1 : n < 5 ? 2 : 3;
}

export interface DemandZone {
  id: string;
  nameAr: string;
  nameEn: string;
  polygon: import('./geo').GeoPolygon;
  /** Orders likely from this zone in the next hour. */
  expected: number;
  /** Orders waiting for a driver there now. */
  waiting: number;
  level: 0 | 1 | 2 | 3;
}
export interface DemandView {
  at: string;
  zones: DemandZone[];
}
