import { z } from 'zod';
import type { Dirhams } from './money';
import type { ParcelSize, VehicleType } from './pricing';

/**
 * How orders reach drivers. The super admin can change every number in the dashboard.
 * Each round offers the order to the nearest free drivers at once; the first to accept gets it.
 */
export const dispatchSettingsSchema = z.object({
  /** Seconds a driver has to accept an offer. */
  offerSeconds: z.number().int().min(10).max(120),
  /** Drivers offered the order in each round. */
  driversPerRound: z.number().int().min(1).max(10),
  /** Search radius in the first round, in km. */
  startRadiusKm: z.number().min(0.5).max(50),
  /** How much the radius grows each round, in km. */
  radiusStepKm: z.number().min(0).max(50),
  maxRadiusKm: z.number().min(0.5).max(100),
  /** After this many minutes without a driver, the order shows as an alert in the dashboard. */
  alertAfterMinutes: z.number().int().min(1).max(120),
  /** A failed delivery (no answer, wrong address) unlocks only after this many calls to the recipient… */
  failMinCalls: z.number().int().min(0).max(10),
  /** …and this many minutes waiting at the drop-off. */
  failWaitMinutes: z.number().int().min(0).max(60),
  /** Orders with goods worth at least this much (in dirhams) need the recipient's 4-digit code. */
  deliveryCodeFrom: z.number().int().min(0),
  /** Whether the driver must photograph the parcel at handover. Off: the photo is optional. */
  deliveryPhotoRequired: z.boolean(),
  /** Text the recipient the tracking link when the driver picks up the parcel. */
  trackingSms: z.boolean(),
  /** Control tower: an active order whose driver has not moved for this many minutes is flagged. */
  stalledMinutes: z.number().int().min(3).max(120),
  /** Control tower: an order still waiting for the recipient's pin after this many minutes is flagged. */
  pinWaitMinutes: z.number().int().min(5).max(24 * 60),
  /** Control tower: a driver at the pickup for this many minutes without the parcel is flagged. */
  pickupWaitMinutes: z.number().int().min(3).max(120),
  /** Control tower: a driver at the drop-off for this many minutes is flagged. */
  dropWaitMinutes: z.number().int().min(3).max(120),
  /** Once the search has reached the widest radius, drivers who passed get the order again after this many minutes. */
  reofferMinutes: z.number().int().min(1).max(60),
  /** Car drivers also get motorbike orders, after motorbikes alone had this many minutes. */
  carsTakeMotorbikeOrders: z.boolean(),
  bikeOnlyMinutes: z.number().int().min(0).max(60),
  /** Text the recipient their pin link again after this many minutes without a pin. 0: never. */
  pinReminderMinutes: z.number().int().min(0).max(24 * 60),
  /** An order still waiting for the recipient's pin after this many hours is cancelled, free. */
  pinExpireHours: z.number().int().min(1).max(168),
  /**
   * Orders sent to an area without a pin wait for the customer to confirm on their link
   * (or drop a pin) before a driver is sent, so drivers don't go out for nobody.
   */
  confirmAreaOrders: z.boolean(),
  /**
   * An area order the customer has not confirmed after this many minutes is sent to drivers anyway
   * (the area is known and priced), so a customer who never opens the link still gets the parcel. 0: keep waiting.
   */
  confirmWaitMinutes: z.number().int().min(0).max(24 * 60),
  /**
   * The give-back rule: this many orders given back after accepting, within the window,
   * pauses the driver automatically. "Seller not ready" never counts. 0: off.
   */
  releaseLimit: z.number().int().min(0).max(50),
  releaseWindowDays: z.number().int().min(1).max(90),
  releasePauseHours: z.number().int().min(1).max(720),
  /** A driver must be within this many metres of the stop to arrive, deliver or fail. 0: not checked. */
  stopMaxMeters: z.number().int().min(0).max(5000),
});
export type DispatchSettings = z.infer<typeof dispatchSettingsSchema>;

export const DEFAULT_DISPATCH_SETTINGS: DispatchSettings = {
  offerSeconds: 30,
  driversPerRound: 3,
  startRadiusKm: 3,
  radiusStepKm: 3,
  maxRadiusKm: 15,
  alertAfterMinutes: 5,
  failMinCalls: 3,
  failWaitMinutes: 10,
  deliveryCodeFrom: 300_000,
  deliveryPhotoRequired: false,
  trackingSms: true,
  stalledMinutes: 15,
  pinWaitMinutes: 30,
  pickupWaitMinutes: 15,
  dropWaitMinutes: 15,
  reofferMinutes: 3,
  carsTakeMotorbikeOrders: true,
  bikeOnlyMinutes: 2,
  pinReminderMinutes: 15,
  pinExpireHours: 24,
  confirmAreaOrders: true,
  confirmWaitMinutes: 30,
  releaseLimit: 3,
  releaseWindowDays: 7,
  releasePauseHours: 24,
  stopMaxMeters: 500,
};

/** A location older than this does not count: the driver's phone has stopped reporting. */
export const LOCATION_FRESH_SECONDS = 120;

export const OFFER_STATUSES = ['open', 'accepted', 'rejected', 'expired', 'taken', 'withdrawn'] as const;
export type OfferStatus = (typeof OFFER_STATUSES)[number];

export const driverOnlineSchema = z.object({ online: z.boolean() });

export const driverLocationSchema = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  /** Metres, as the phone reports it. */
  accuracy: z.number().min(0).max(100_000).optional(),
});
export type DriverLocationInput = z.infer<typeof driverLocationSchema>;

/** What a driver sees on the offer card. Exact addresses stay hidden until they accept. */
export interface OfferView {
  id: string;
  orderId: string;
  code: string;
  expiresAt: string;
  /** Counted on the server, so a wrong phone clock does not matter. */
  secondsLeft: number;
  totalSeconds: number;
  earnings: Dirhams;
  /** Cash to collect from the recipient at the door. */
  cashToCollect: Dirhams;
  /** From the driver to the pickup, in metres. */
  toPickupMeters: number;
  /** From pickup to drop-off in a straight line, in metres. */
  tripMeters: number | null;
  pickupZone: { nameAr: string; nameEn: string } | null;
  dropZone: { nameAr: string; nameEn: string } | null;
  /** The shop's pin, for the offer's map. */
  pickupAt: { lat: number; lng: number };
  /** Only roughly (about 1 km), so the recipient's door stays private until a driver accepts. */
  dropNear: { lat: number; lng: number } | null;
  vehicle: VehicleType;
  parcel: { size: ParcelSize; pieces: number; weightKg: number };
  photoUrl: string | null;
  /** The shop's handling rules (fragile, no opening…); missing on an older server. */
  handling?: import('./orders').HandlingOption[];
  /** When the customer will be home: "التسليم بعد 17:00". */
  window?: { kind: import('./windows').WindowKind; start: string; end: string } | null;
}

/** Why a delivery failed. Refused in person needs no waiting or calls; the others do. */
export const FAIL_REASONS = ['no_answer', 'wrong_address', 'refused', 'unsafe', 'other'] as const;
export type FailReason = (typeof FAIL_REASONS)[number];
export const FAIL_REASONS_NEEDING_WAIT: readonly FailReason[] = ['no_answer', 'wrong_address'];

/** Why a driver gives an order back before pickup. Recorded against the driver. */
/** bad_packaging: the parcel is not packed well enough to carry; needs a photo and never counts against the driver. */
export const RELEASE_REASONS = ['vehicle_problem', 'too_far', 'seller_not_ready', 'bad_packaging', 'emergency', 'other'] as const;
/** Reasons that are the shop's doing, not the driver's. */
export const RELEASE_REASONS_NOT_COUNTED: readonly ReleaseReason[] = ['seller_not_ready', 'bad_packaging'];
export type ReleaseReason = (typeof RELEASE_REASONS)[number];

/**
 * A step done with no signal reaches the server later: when it happened and where the
 * phone was then. Without them, the step is now, where the phone last reported.
 */
export const stepMetaSchema = z.object({
  doneAt: z.string().datetime().optional(),
  where: z.object({ lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180), accuracy: z.number().min(0).max(100_000).optional() }).optional(),
});
export type StepMeta = z.infer<typeof stepMetaSchema>;
/** The oldest a step saved on the phone may be when it arrives. */
export const QUEUED_STEP_MAX_HOURS = 12;

/** The steps a phone can save with no signal, by their path. */
export const QUEUED_STEPS = ['arrived', 'picked-up', 'delivered', 'failed', 'returned'] as const;
export type QueuedStep = (typeof QUEUED_STEPS)[number];

/** The phone tells the office that a step it saved with no signal was refused when it arrived. */
export const refusedStepSchema = z.object({
  orderId: z.string().uuid(),
  step: z.enum(QUEUED_STEPS),
  code: z.string().trim().min(1).max(60),
  doneAt: z.string().datetime().optional(),
});

const photoIds = z.array(z.string().uuid()).min(1).max(3);
export const arrivedSchema = stepMetaSchema;
export const pickedUpSchema = stepMetaSchema.extend({ photoIds });
export const deliveredSchema = stepMetaSchema.extend({
  /** Optional unless the super admin requires it in the settings. */
  photoIds: z.array(z.string().uuid()).max(3).default([]),
  /** The driver confirms collecting the exact cash; required when there is cash to collect. */
  cashConfirmed: z.boolean().default(false),
  code: z.string().regex(/^\d{4}$/).optional(),
});
export const failedSchema = stepMetaSchema.extend({ reason: z.enum(FAIL_REASONS), note: z.string().trim().max(300).optional(), photoIds });
export const returnedSchema = stepMetaSchema.extend({ photoIds });
export const releaseSchema = z
  .object({
    reason: z.enum(RELEASE_REASONS),
    note: z.string().trim().max(300).optional(),
    /** A camera photo of the packaging, for bad_packaging. */
    photoIds: z.array(z.string().uuid()).max(3).default([]),
  })
  .refine((r) => r.reason !== 'bad_packaging' || r.photoIds.length > 0, { message: 'packaging photo needed', path: ['photoIds'] });
export const callSchema = z.object({ to: z.enum(['seller', 'recipient']) });

export const ORDER_EVENTS = [
  'created',
  'located',
  'assigned',
  'released',
  'arrived_pickup',
  'picked_up',
  'arrived_drop',
  'call',
  'delivered',
  'failed',
  'returned',
  'cancelled',
  'edited',
  'code_reset',
  'return_confirmed',
  'return_disputed',
  'pin_reminder',
  'step_refused',
  /** Held until the shop opens. */
  'held',
  /** A held order went to drivers. */
  'released_hold',
  /** Trying on at the door: started, then how it ended, then the shop's answer to "kept some". */
  'try_started',
  'try_outcome',
  'kept_some_answer',
  /** A delivery window was chosen or changed (data: kind, start, end, by). */
  'window',
] as const;
export type OrderEventType = (typeof ORDER_EVENTS)[number];

export interface OrderEventView {
  type: OrderEventType;
  at: string;
  /** Who did it: the driver's or staff member's name, when known. */
  by: string | null;
  data: Record<string, unknown> | null;
}

/** The order a driver is working on, once accepted. */
export interface DriverJobView {
  orderId: string;
  code: string;
  /** Failed: the parcel is still with the driver, on its way back to the seller. */
  status: 'assigned' | 'picked_up' | 'failed';
  assignedAt: string;
  arrivedPickupAt: string | null;
  pickedUpAt: string | null;
  arrivedDropAt: string | null;
  failedAt: string | null;
  /** Calls to the recipient since arriving at the drop-off. */
  recipientCalls: number;
  /** Whether the recipient's 4-digit code is needed to deliver. */
  needsCode: boolean;
  /** What unlocks a failed delivery, from the settings. */
  failRules: { minCalls: number; waitMinutes: number };
  /** Whether a delivery photo is required. */
  deliveryPhotoRequired: boolean;
  /** Unread chat messages, per conversation. */
  unread: import('./chat').ChatUnread;
  pickup: {
    lat: number;
    lng: number;
    details: string | null;
    zone: { nameAr: string; nameEn: string } | null;
    /* From the shop's saved address (next build); missing on an older server. */
    label?: string | null;
    building?: string | null;
    /** The shop's standing note for every driver. */
    note?: string | null;
    /** The branch phone, when the shop gave one. */
    phone?: string | null;
    storefrontUrl?: string | null;
  };
  seller: { name: string | null; shopName: string | null; phone: string };
  drop: {
    lat: number | null;
    lng: number | null;
    details: string | null;
    landmark: string | null;
    area: string | null;
    zone: { nameAr: string; nameEn: string } | null;
    /** The customer's saved door: verified by an earlier delivery, and what earlier drivers said about it. */
    door?: { placeId: string; name: string; verified: boolean; tips: import('./places').DoorTipView[] } | null;
  };
  recipient: { name: string; phone: string };
  earnings: Dirhams;
  cashToCollect: Dirhams;
  /** Paid by bank transfer: whether finance has confirmed it, and whether delivery waits for that. */
  transfer: { amount: Dirhams; confirmed: boolean; mustConfirm: boolean } | null;
  parcel: { size: ParcelSize; pieces: number; weightKg: number; description: string | null };
  notes: string | null;
  /** The shop's voice note for this order. */
  noteVoice?: import('./chat').VoiceView | null;
  photos: { id: string; kind: string; url: string }[];
  handling?: import('./orders').HandlingOption[];
  /** When the customer will be home: "التسليم بعد 17:00". */
  window?: { kind: import('./windows').WindowKind; start: string; end: string } | null;
  /** Try at the door: the wait the shop paid for, and how far along it is. */
  tryAtDoor?: { minutes: number; startedAt: string | null; outcome: import('./orders').TryOutcome | null } | null;
}

/** The driver assigned to an order, as the seller and staff see them. */
export interface AssignedDriver {
  id: string;
  name: string | null;
  phone: string;
  vehicleType: VehicleType | null;
  plate: string | null;
  vehicleModel: string | null;
}

/** A phone's Expo push address, sent by the apps after login. */
export const pushTokenSchema = z.object({
  token: z.string().regex(/^Expo(nent)?PushToken\[[A-Za-z0-9_-]+\]$/).max(200),
  app: z.enum(['seller', 'driver']),
  lang: z.enum(['ar', 'en']).default('ar'),
  platform: z.enum(['android', 'ios']),
  /** The app build carries Wasly's own offer chime (driver builds from 1.3.0). */
  offerSound: z.boolean().default(false),
  /**
   * How this app shows an order's card: 'tag' = one notification per order, replaced in place
   * (Android, the quiet channel is made); 'live' = the build also draws Android's live card.
   */
  orderCard: z.enum(['tag', 'live']).optional(),
});
export const removePushTokenSchema = z.object({ token: z.string().max(200) });

/** What a notification is about, so a tap opens the right screen. */
export type PushData = { type: 'offer' | 'order' | 'cancelled' | 'chat' | 'job' | 'support' | 'money' | 'paused' | 'card' | 'invite'; orderId?: string; /** The order's own card. */ card?: boolean; quiet?: boolean; ticketId?: string; thread?: 'seller_driver' | 'driver_recipient' };
/** Android channel for new offers: loud, vibrating, shown over other apps. */
export const OFFER_CHANNEL = 'offers';
/** Android fixes a channel's sound once made, so the chime needs a channel of its own. */
export const OFFER_SOUND_CHANNEL = 'offers_chime';
/** The chime's file in the app build (Android res/raw, iOS bundle). */
export const OFFER_SOUND = 'wasly_offer.wav';
export const ORDER_CHANNEL = 'orders';
/** The order card's time changes: shown, without a sound. */
export const ORDER_QUIET_CHANNEL = 'orders_quiet';
export const orderCardTag = (orderId: string) => `order-${orderId}`;
/** The time on a card is sent again when it moved this much, or this long after the last one. */
export const CARD_MIN_CHANGE_MINUTES = 3;
export const CARD_REFRESH_MINUTES = 5;
