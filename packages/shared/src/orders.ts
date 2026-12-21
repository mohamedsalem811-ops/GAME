import { z } from 'zod';
import { windowChoiceSchema } from './windows';
import { LatLng, latLngSchema, polygonSchema } from './geo';
import { phoneSchema } from './auth';
import {
  FEE_PAYERS,
  PARCEL_SIZES,
  PAYMENT_METHODS,
  pricingSettingsSchema,
  Quote,
  sellerDealSchema,
  VEHICLE_TYPES,
  VehicleType,
} from './pricing';

export const ORDER_STATUSES = [
  /** Waiting for the recipient to drop a pin through their link. */
  'awaiting_location',
  /** Priced and waiting for a driver. */
  'pending',
  'assigned',
  'picked_up',
  'delivered',
  'failed',
  'returned',
  'cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

/** Statuses where the seller may still cancel for free. */
export const FREE_CANCEL_STATUSES: OrderStatus[] = ['awaiting_location', 'pending'];
/** Statuses where cancelling costs the cancellation fee. */
export const PAID_CANCEL_STATUSES: OrderStatus[] = ['assigned'];

export const SELLER_TYPES = ['shop', 'individual', 'social'] as const;

export const sellerProfileSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  shopName: z.string().trim().min(1).max(80).optional(),
  sellerType: z.enum(SELLER_TYPES).optional(),
  pageUrl: z.string().trim().max(300).optional().or(z.literal('')),
});
export type SellerProfileInput = z.infer<typeof sellerProfileSchema>;

/* ---- Shop opening hours. Tripoli is UTC+2 all year. ---- */

const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
/** One opening on one weekday (0 = Sunday, 6 = Saturday). A close at or before the open runs past midnight. */
export const shopOpeningSchema = z.object({ day: z.number().int().min(0).max(6), open: hhmm, close: hhmm });
export type ShopOpening = z.infer<typeof shopOpeningSchema>;
/** No openings means no hours set: always open. Up to three openings a day (a lunch break, a late shift). */
export const shopHoursSchema = z.array(shopOpeningSchema).max(21);
export type ShopHours = z.infer<typeof shopHoursSchema>;

export const TRIPOLI_OFFSET_MS = 2 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const toMinutes = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));

/** Whether the shop is open at that moment. */
export function shopOpenAt(hours: ShopHours, at: Date): boolean {
  if (!hours.length) return true;
  const local = new Date(at.getTime() + TRIPOLI_OFFSET_MS);
  const day = local.getUTCDay();
  const minute = local.getUTCHours() * 60 + local.getUTCMinutes();
  const yesterday = (day + 6) % 7;
  return hours.some((h) => {
    const open = toMinutes(h.open);
    const close = toMinutes(h.close);
    const overnight = close <= open;
    if (h.day === day) return overnight ? minute >= open : minute >= open && minute < close;
    return overnight && h.day === yesterday && minute < close;
  });
}

/** The next moment the shop opens after `at`, within a week; null when no hours are set or it never opens. */
export function shopNextOpening(hours: ShopHours, at: Date): Date | null {
  if (!hours.length) return null;
  const local = at.getTime() + TRIPOLI_OFFSET_MS;
  const dayStart = local - (local % DAY_MS);
  const today = new Date(dayStart).getUTCDay();
  for (let d = 0; d <= 7; d++) {
    const day = (today + d) % 7;
    const opens = hours
      .filter((h) => h.day === day)
      .map((h) => dayStart + d * DAY_MS + toMinutes(h.open) * 60_000 - TRIPOLI_OFFSET_MS)
      .sort((a, b) => a - b);
    const next = opens.find((t) => t > at.getTime());
    if (next !== undefined) return new Date(next);
  }
  return null;
}

/**
 * A pickup address. On an edit, a field left out keeps its value; null clears it.
 * Older apps send only label, point, details and isDefault.
 */
export const addressSchema = latLngSchema.extend({
  label: z.string().trim().min(1).max(60),
  details: z.string().trim().max(200).optional(),
  isDefault: z.boolean().optional(),
  building: z.string().trim().max(80).nullish(),
  /** The standing note every driver sees at this pickup. */
  note: z.string().trim().max(300).nullish(),
  /** The branch's own phone, for the driver to call. */
  phone: phoneSchema.nullish(),
  hours: shopHoursSchema.optional(),
  /** Uploaded first with POST /photos, kind storefront. */
  storefrontPhotoId: z.string().uuid().nullish(),
  /** Handling options ticked on every order from here. */
  handling: z.lazy(() => handlingSchema).optional(),
});
export type AddressInput = z.infer<typeof addressSchema>;

const lydAmount = z.number().int().min(0).max(100_000_000);

/**
 * Where the parcel goes: a pin the seller drops, a zone the seller picks
 * while the recipient's link gives the exact pin, or the link alone.
 */
export const dropSchema = z
  .object({
    point: latLngSchema.optional(),
    zoneId: z.string().uuid().optional(),
    askRecipient: z.boolean().default(false),
    landmark: z.string().trim().max(200).optional(),
    area: z.string().trim().max(80).optional(),
  })
  .refine((d) => d.point || d.zoneId || d.askRecipient, { message: 'drop_location_required' });

export const pickupSchema = z
  .object({ addressId: z.string().uuid().optional(), point: latLngSchema.optional(), details: z.string().trim().max(200).optional() })
  .refine((p) => p.addressId || p.point, { message: 'pickup_required' });

export const parcelSchema = z.object({
  size: z.enum(PARCEL_SIZES),
  pieces: z.number().int().min(1).max(500).default(1),
  weightKg: z.number().min(0).max(5000).default(0),
  description: z.string().trim().max(200).optional(),
});

export const quoteRequestSchema = z.object({
  pickup: pickupSchema,
  drop: dropSchema,
  parcel: parcelSchema,
  paymentMethod: z.enum(PAYMENT_METHODS),
  feePayer: z.enum(FEE_PAYERS),
  goodsAmount: lydAmount.default(0),
});
export type QuoteRequest = z.input<typeof quoteRequestSchema>;

/**
 * Photos on an order (the seller's parcel photos; the driver's at pickup, delivery
 * and failed attempts), and a driver's documents, taken by staff at the office.
 */
export const PHOTO_KINDS = ['parcel', 'pickup', 'delivery', 'attempt', 'return', 'id_card', 'licence', 'vehicle', 'vehicle_papers', 'driver_face', 'signature', 'chat', 'storefront'] as const;
export type PhotoKind = (typeof PHOTO_KINDS)[number];
export const MAX_PARCEL_PHOTOS = 3;
/** Largest upload the API accepts; the apps shrink photos well below this first. */
export const MAX_PHOTO_BYTES = 8 * 1024 * 1024;

export interface PhotoView {
  id: string;
  kind: PhotoKind;
  /** Private link that works for about an hour. */
  url: string;
  width: number;
  height: number;
}

export const createOrderSchema = quoteRequestSchema.extend({
  recipient: z.object({ name: z.string().trim().min(1).max(80), phone: phoneSchema }),
  vehicle: z.enum(VEHICLE_TYPES),
  notes: z.string().trim().max(300).optional(),
  /** Uploaded first with POST /photos. */
  photoIds: z.array(z.string().uuid()).max(MAX_PARCEL_PHOTOS).default([]),
  /** Left out: the pickup address's defaults. Used only while the handling switch is on. */
  handling: z.lazy(() => handlingSchema).optional(),
  /** The shop is closed now: hold the order and send it when it opens (else shop_closed). */
  sendAtOpening: z.boolean().optional(),
  /** With try_on: how long the driver waits while the customer tries it on. */
  tryMinutes: z.union([z.literal(5), z.literal(10)]).optional(),
  /** When the customer will be home, while delivery windows are on. Left out: now. */
  window: z.lazy(() => windowChoiceSchema).optional(),
});
export type CreateOrderInput = z.input<typeof createOrderSchema>;

/** A recipient the seller sent to before, for one-tap reuse. Built from past orders. */
export interface SavedCustomer {
  name: string;
  phone: string;
  orders: number;
  lastAt: string;
  /** The exact pin from the last order that had one (the seller's or the recipient's own). */
  point: LatLng | null;
  zoneId: string | null;
  area: string | null;
  landmark: string | null;
}

export const mapLinkSchema = z.object({ url: z.string().trim().url().max(500) });

export const customersQuerySchema = z.object({ q: z.string().trim().max(40).optional() });

/** Before sending: has this number refused deliveries on Wasly before? Counts only, never who sent them. */
export const recipientCheckQuerySchema = z.object({ phone: phoneSchema });
export interface RecipientCheck {
  /** Refused at the door, in the last 180 days, from any seller. */
  refused: number;
  /** Could not be delivered for another reason (no answer, wrong address). */
  failed: number;
  delivered: number;
  /** Worth a warning: refused once, or failed twice with nothing delivered. */
  warn: boolean;
  /** The customer's saved door, while saved places are on: the area only. */
  place?: import('./places').PlaceHint | null;
}
export const RECIPIENT_CHECK_DAYS = 180;

export const cancelOrderSchema = z.object({ reason: z.string().trim().max(200).optional() });

export const recipientConfirmSchema = z.object({ details: z.string().trim().max(200).optional(), window: z.lazy(() => windowChoiceSchema).optional() });
export const recipientLocationSchema = latLngSchema.extend({ details: z.string().trim().max(200).optional() });

export interface VehicleQuote {
  vehicle: VehicleType;
  available: boolean;
  quote: Quote | null;
}

export interface QuoteResponse {
  pickupZone: { id: string; nameAr: string; nameEn: string } | null;
  dropZone: { id: string; nameAr: string; nameEn: string } | null;
  suggested: VehicleType;
  vehicles: VehicleQuote[];
}

/* ---- Dashboard ---- */

export const zoneSchema = z.object({
  nameAr: z.string().trim().min(1).max(60),
  nameEn: z.string().trim().min(1).max(60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#14B8A6'),
  polygon: polygonSchema,
  active: z.boolean().default(true),
  sortOrder: z.number().int().min(0).max(10_000).default(100),
});
export type ZoneInput = z.input<typeof zoneSchema>;

export const priceUpdatesSchema = z.object({
  entries: z
    .array(
      z.object({
        fromZoneId: z.string().uuid(),
        toZoneId: z.string().uuid(),
        vehicle: z.enum(VEHICLE_TYPES),
        /** null removes the price. */
        price: lydAmount.nullable(),
        /** Also set the other direction to the same price. */
        bothWays: z.boolean().default(true),
      }),
    )
    .min(1)
    .max(5000),
});

export const pricingSettingsUpdateSchema = pricingSettingsSchema;

/** Body of the draft loader: `replace` swaps out zones already drawn. */
export const loadDraftSchema = z.object({ replace: z.boolean().default(false) }).default({ replace: false });

export const simulateSchema = z.object({ pickup: latLngSchema, drop: latLngSchema });

export const sellerDealUpdateSchema = z.object({ deal: sellerDealSchema.nullable() });

/** Short code shown to people: WS-1042. */
export const orderCode = (number: number) => `WS-${number}`;

/* ---- Handling options (next build, phase 1) ---- */

/** How a parcel must be handled. The shop ticks them; the driver sees them from the offer to the door. */
export const HANDLING_OPTIONS = [
  /** No opening before paying. */
  'no_open',
  /** The customer may open and check before paying; the driver waits a little. */
  'inspect',
  /** No trying on. */
  'no_try',
  /** Try at the door: the driver waits 5 or 10 minutes, for a fee. */
  'try_on',
  'fragile',
  'this_side_up',
  /** Food: straight there, no other stops. */
  'food',
  'documents',
  /** High value: handed over only with the customer's code. */
  'high_value',
] as const;
export type HandlingOption = (typeof HANDLING_OPTIONS)[number];

/** Pairs that can't both be ticked: you can't look inside or try on without opening, nor try on what can't be tried. */
export const HANDLING_CLASHES: readonly (readonly [HandlingOption, HandlingOption])[] = [
  ['no_open', 'inspect'],
  ['no_open', 'try_on'],
  ['no_try', 'try_on'],
];

/** The first clashing pair in a choice, or null when they all fit together. */
export function handlingClash(options: readonly HandlingOption[]): readonly [HandlingOption, HandlingOption] | null {
  return HANDLING_CLASHES.find(([a, b]) => options.includes(a) && options.includes(b)) ?? null;
}

/** The options a choice greys out. */
export function handlingBlocked(options: readonly HandlingOption[]): HandlingOption[] {
  const blocked = new Set<HandlingOption>();
  for (const [a, b] of HANDLING_CLASHES) {
    if (options.includes(a)) blocked.add(b);
    if (options.includes(b)) blocked.add(a);
  }
  return [...blocked].filter((o) => !options.includes(o));
}

/** The waits offered for trying at the door, in minutes. */
export const TRY_MINUTES = [5, 10] as const;
export type TryMinutes = (typeof TRY_MINUTES)[number];

/** A list of options: no repeats, no clashes. The server answers a clash with handling_clash. */
export const handlingSchema = z
  .array(z.enum(HANDLING_OPTIONS))
  .max(HANDLING_OPTIONS.length)
  .refine((o) => new Set(o).size === o.length, 'repeated option');

export const HANDLING_LABELS: Record<HandlingOption, { ar: string; en: string; icon: string }> = {
  no_open: { ar: 'ممنوع الفتح', en: 'No opening', icon: '🔒' },
  inspect: { ar: 'يسمح بالمعاينة', en: 'May inspect', icon: '👀' },
  no_try: { ar: 'ممنوع القياس', en: 'No trying on', icon: '🚫' },
  try_on: { ar: 'يسمح بالقياس', en: 'Try at the door', icon: '👗' },
  fragile: { ar: 'قابل للكسر', en: 'Fragile', icon: '🥚' },
  this_side_up: { ar: 'هذا الجانب للأعلى', en: 'This side up', icon: '⬆️' },
  food: { ar: 'أكل', en: 'Food', icon: '🍲' },
  documents: { ar: 'مستندات', en: 'Documents', icon: '📄' },
  high_value: { ar: 'قيمة عالية', en: 'High value', icon: '💎' },
};

/** What each option tells the customer on the tracking page. */
export const HANDLING_CUSTOMER_TEXT: Record<HandlingOption, { ar: string; en: string }> = {
  no_open: { ar: 'الدفع قبل الفتح.', en: 'Pay before opening.' },
  inspect: { ar: 'تقدر تفتح الطرد وتشوفه قبل ما تدفع.', en: 'You may open and check the parcel before paying.' },
  no_try: { ar: 'القياس غير مسموح.', en: 'Trying on is not allowed.' },
  try_on: { ar: 'تقدر تقيس عند الباب، والسائق ينتظرك {minutes} دقائق.', en: 'You can try it on at the door; the driver waits {minutes} minutes.' },
  fragile: { ar: 'الطرد قابل للكسر.', en: 'The parcel is fragile.' },
  this_side_up: { ar: 'الطرد يُحمل وهذا الجانب للأعلى.', en: 'The parcel is carried this side up.' },
  food: { ar: 'أكل: السائق جاي لك مباشرة.', en: 'Food: the driver comes straight to you.' },
  documents: { ar: 'مستندات.', en: 'Documents.' },
  high_value: { ar: 'قيمة عالية: جهّز رمز الاستلام.', en: 'High value: have your delivery code ready.' },
};

/** One-tap notes for the driver; the seller can still type their own. */
export const DRIVER_NOTE_CHIPS: { ar: string; en: string }[] = [
  { ar: 'اتصل قبل ما توصل', en: 'Call before you arrive' },
  { ar: 'الطرد عند الكاشير', en: 'The parcel is at the till' },
  { ar: 'ادخل من الباب الخلفي', en: 'Use the back door' },
  { ar: 'لا تطرق الباب، اتصل', en: 'Don’t knock, call' },
  { ar: 'الزبون يفضّل الرسائل', en: 'The customer prefers messages' },
  { ar: 'سلّم للزبون نفسه فقط', en: 'Hand it to the customer only' },
];

/** How trying on at the door ended. */
export const TRY_OUTCOMES = ['kept_all', 'kept_some', 'kept_none'] as const;
export type TryOutcome = (typeof TRY_OUTCOMES)[number];

/** The driver, after the customer tried it on. */
export const tryOutcomeSchema = z
  .object({
    outcome: z.enum(TRY_OUTCOMES),
    /** kept_some: the cash the customer paid for what they kept, in dirhams. */
    collected: z.number().int().min(0).optional(),
    /** kept_some: how many pieces come back to the shop. */
    piecesBack: z.number().int().min(1).max(50).optional(),
    /** kept_some: camera photos of what comes back. */
    photoIds: z.array(z.string().uuid()).max(3).default([]),
    note: z.string().trim().max(300).optional(),
  })
  .refine((t) => t.outcome !== 'kept_some' || (t.collected !== undefined && t.photoIds.length > 0), { message: 'amount and photo needed', path: ['collected'] });

/** The shop answers a "kept some" amount: accept it, or say it is wrong (a support ticket opens). */
export const keptSomeAnswerSchema = z.object({ accept: z.boolean(), note: z.string().trim().max(500).optional() });
