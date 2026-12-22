import { z } from 'zod';

/**
 * The next build's features, each behind a switch the super admin flips in Settings.
 * Everything ships off. "chosen" turns a feature on for listed shops and drivers only, so a
 * new feature can be tried on a test shop and a test driver before everyone gets it.
 */
export const FEATURES = [
  /** Up to three saved pickup addresses, with notes, hours and a storefront photo. */
  'shopAddresses',
  /** Quick notes and a voice note for the driver on each order. */
  'driverNotes',
  /** Handling options: no opening, may inspect, no trying on, fragile and the rest. */
  'handling',
  /** The driver waits while the customer tries the goods on, for a fee. */
  'tryAtDoor',
  /** Orders made while the shop is closed wait for its opening time. */
  'shopHours',
  /** The balance with its parts, the statement, and payouts to a bank account. */
  'bankPayouts',
  /** A weekly payout made by itself, on the day the shop picks. */
  'autoPayouts',
  /** Customers save their door once, for orders from any shop. */
  'savedPlaces',
  /** The customer or the shop picks when the parcel should arrive. */
  'deliveryWindows',
  /** The shop's monthly card and its milestone cards. */
  'shopCards',
  /** The driver's milestone cards. */
  'driverMilestones',
  /** Busy zones shaded on the driver's map. */
  'demandMap',
  /** Customer messages by WhatsApp, with text messages as the fallback. */
  'whatsapp',
  /** The short new-order screen: phone, place and money; the rest under "more options". */
  'simpleOrder',
  /** The driving screen: three large controls while on the way. */
  'bigButtons',
  /** A practice order for new shops. */
  'shopGuide',
  /** A practice delivery for new drivers. */
  'practiceDelivery',
  /** Invite a shop or a driver with a code. The reward has its own switch. */
  'invites',
  /** One notification per order that updates itself (Android). */
  'orderCard',
] as const;
export type FeatureKey = (typeof FEATURES)[number];

export const FEATURE_MODES = ['off', 'chosen', 'everyone'] as const;
export type FeatureMode = (typeof FEATURE_MODES)[number];

/** At most this many shops and drivers on a "chosen" list. */
export const MAX_CHOSEN = 50;

export const featureSwitchSchema = z.object({
  mode: z.enum(FEATURE_MODES),
  /** User ids of the shops and drivers who get the feature while the mode is "chosen". */
  chosen: z.array(z.string().uuid()).max(MAX_CHOSEN),
});
export type FeatureSwitch = z.infer<typeof featureSwitchSchema>;

const int = (min: number, max: number) => z.number().int().min(min).max(max);

/** The numbers behind the features: section 9 of the plan. Money in dirhams (1 LYD = 1000). */
export const featureNumbersSchema = z.object({
  /* Shop addresses */
  maxAddresses: int(1, 10),
  /** An address whose pin is this far from where drivers really pick up... */
  pinCheckMeters: int(20, 2000),
  /** ...this many times in a row gets a "move your pin?" suggestion. */
  pinCheckPickups: int(1, 20),
  /* Handling and try at the door */
  /** The free wait while the customer looks before paying. */
  inspectMinutes: int(0, 10),
  tryFee5: int(0, 100_000),
  tryFee10: int(0, 100_000),
  /** How long the shop has to accept a "kept some" amount before it is accepted for it. */
  keptSomeAcceptHours: int(1, 168),
  /* Saved places */
  placesPerPhone: int(1, 10),
  verifiedDoorMeters: int(10, 500),
  placesExpireMonths: int(1, 60),
  /* Delivery windows */
  windowLeadMinutes: int(0, 180),
  /** A held order goes to drivers this long before its time (a shop's opening). */
  holdLeadMinutes: int(0, 60),
  exactSlotFee: int(0, 100_000),
  /** Minutes added to the worked-out prayer times so they match the local timetable. */
  prayerOffsetMinutes: int(-30, 30),
  /* Balance and bank payouts */
  /** A delivered order's money becomes available this long after delivery. 0 = at once, as today. */
  claimsHoldHours: int(0, 168),
  /** The day's batch closes at this time, Tripoli. */
  bankCutoff: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  freeTransfersPerWeek: int(0, 10),
  extraTransferFee: int(0, 100_000),
  /** Payouts above this need the super admin's approval too. */
  secondApprovalAbove: int(0, 100_000_000),
  /** A new or changed bank account waits this long before money can go to it. */
  accountHoldHours: int(0, 336),
  /** Small payouts from verified shops with clean records approve themselves. */
  autoApproveSmall: z.boolean(),
  autoApproveBelow: int(0, 10_000_000),
  /** A shop's first payout within this many days of joining is checked by a person. */
  newShopReviewDays: int(0, 90),
  /** A payout this many times the shop's usual is flagged. */
  unusualPayoutFactor: z.number().min(1).max(50),
  /* Cards */
  monthlyCardMinimum: int(0, 1000),
  /* WhatsApp */
  whatsappFallbackMinutes: int(1, 60),
  /* Practice */
  /** A driver who has never delivered must finish the practice before going online. */
  practiceRequired: z.boolean(),
});
export type FeatureNumbers = z.infer<typeof featureNumbersSchema>;

export const featureSettingsSchema = z.object({
  switches: z.object(Object.fromEntries(FEATURES.map((f) => [f, featureSwitchSchema])) as Record<FeatureKey, typeof featureSwitchSchema>),
  numbers: featureNumbersSchema,
});
export type FeatureSettings = z.infer<typeof featureSettingsSchema>;

export const DEFAULT_FEATURE_NUMBERS: FeatureNumbers = {
  maxAddresses: 3,
  pinCheckMeters: 150,
  pinCheckPickups: 3,
  inspectMinutes: 2,
  tryFee5: 2000,
  tryFee10: 3000,
  keptSomeAcceptHours: 24,
  placesPerPhone: 3,
  verifiedDoorMeters: 50,
  placesExpireMonths: 12,
  windowLeadMinutes: 25,
  holdLeadMinutes: 10,
  exactSlotFee: 0,
  prayerOffsetMinutes: 0,
  claimsHoldHours: 24,
  bankCutoff: '12:00',
  freeTransfersPerWeek: 1,
  extraTransferFee: 1000,
  secondApprovalAbove: 2_000_000,
  accountHoldHours: 48,
  autoApproveSmall: false,
  autoApproveBelow: 200_000,
  newShopReviewDays: 14,
  unusualPayoutFactor: 3,
  monthlyCardMinimum: 10,
  whatsappFallbackMinutes: 2,
  practiceRequired: false,
};

export const DEFAULT_FEATURE_SETTINGS: FeatureSettings = {
  switches: Object.fromEntries(FEATURES.map((f) => [f, { mode: 'off', chosen: [] }])) as unknown as Record<FeatureKey, FeatureSwitch>,
  numbers: DEFAULT_FEATURE_NUMBERS,
};

/** Saved settings over the defaults: a feature added later starts off, a number added later takes its default. */
export function mergeFeatureSettings(stored: unknown): FeatureSettings {
  const s = (stored && typeof stored === 'object' ? stored : {}) as Partial<{ switches: Record<string, unknown>; numbers: Record<string, unknown> }>;
  const switches = {} as Record<FeatureKey, FeatureSwitch>;
  for (const f of FEATURES) {
    const parsed = featureSwitchSchema.safeParse(s.switches?.[f]);
    switches[f] = parsed.success ? parsed.data : DEFAULT_FEATURE_SETTINGS.switches[f];
  }
  const numbers = { ...DEFAULT_FEATURE_NUMBERS } as Record<string, unknown>;
  for (const [k, v] of Object.entries(s.numbers ?? {})) {
    if (!(k in DEFAULT_FEATURE_NUMBERS)) continue;
    const field = featureNumbersSchema.shape[k as keyof FeatureNumbers];
    if (field.safeParse(v).success) numbers[k] = v;
  }
  return { switches, numbers: numbers as FeatureNumbers };
}

/** Whether a feature is on for this shop or driver. With no user, only "everyone" counts. */
export function featureOn(settings: FeatureSettings, feature: FeatureKey, userId?: string | null): boolean {
  const sw = settings.switches[feature];
  if (sw.mode === 'everyone') return true;
  if (sw.mode === 'chosen') return !!userId && sw.chosen.includes(userId);
  return false;
}

/** Every switch, worked out for one user: what the apps receive. */
export type FeatureFlags = Record<FeatureKey, boolean>;

export function featureFlags(settings: FeatureSettings, userId?: string | null): FeatureFlags {
  return Object.fromEntries(FEATURES.map((f) => [f, featureOn(settings, f, userId)])) as FeatureFlags;
}

/** All off: what an app assumes when the server is older than the feature. */
export const NO_FEATURES: FeatureFlags = Object.fromEntries(FEATURES.map((f) => [f, false])) as FeatureFlags;
