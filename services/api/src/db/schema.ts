import { sql } from 'drizzle-orm';
import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';
import {
  FEE_PAYERS,
  GeoPolygon,
  HandlingOption,
  WindowKind,
  TryOutcome,
  ShopHours,
  OFFER_STATUSES,
  ORDER_EVENTS,
  ORDER_STATUSES,
  PARCEL_SIZES,
  PAYMENT_METHODS,
  PHOTO_KINDS,
  Quote,
  ROLES,
  SellerDeal,
  VEHICLE_TYPES,
  WITHDRAWAL_STATUSES,
  BANK_ACCOUNT_STATUSES,
  BATCH_STATUSES,
  StatementMatch,
  AutoPayout,
  PayoutChannel,
  LEAD_KINDS,
  LEAD_STATUSES,
  CHAT_KINDS,
  CHAT_ROLES,
  CHAT_THREADS,
  LEDGER_ACCOUNTS,
  LEDGER_KINDS,
  SUPPORT_CATEGORIES,
  TICKET_STATUSES,
  CLAIM_REASONS,
  CLAIM_STATUSES,
  CLAIM_PAYERS,
  COLLECTION_STATUSES, type CardKind, type ShopMonth } from '@wasly/shared';

export const roleEnum = pgEnum('role', ROLES);
export const userStatusEnum = pgEnum('user_status', ['active', 'pending', 'suspended']);
export const sellerTypeEnum = pgEnum('seller_type', ['shop', 'individual', 'social']);
export const vehicleTypeEnum = pgEnum('vehicle_type', VEHICLE_TYPES);
export const orderStatusEnum = pgEnum('order_status', ORDER_STATUSES);
export const parcelSizeEnum = pgEnum('parcel_size', PARCEL_SIZES);
export const paymentMethodEnum = pgEnum('payment_method', PAYMENT_METHODS);
export const feePayerEnum = pgEnum('fee_payer', FEE_PAYERS);
export const photoKindEnum = pgEnum('photo_kind', PHOTO_KINDS);
export const offerStatusEnum = pgEnum('offer_status', OFFER_STATUSES);
export const orderEventEnum = pgEnum('order_event', ORDER_EVENTS);
export const chatThreadEnum = pgEnum('chat_thread', CHAT_THREADS);
export const chatRoleEnum = pgEnum('chat_role', CHAT_ROLES);
export const chatKindEnum = pgEnum('chat_kind', CHAT_KINDS);
export const ledgerAccountEnum = pgEnum('ledger_account', LEDGER_ACCOUNTS);
export const ledgerKindEnum = pgEnum('ledger_kind', LEDGER_KINDS);
export const supportCategoryEnum = pgEnum('support_category', SUPPORT_CATEGORIES);
export const ticketStatusEnum = pgEnum('ticket_status', TICKET_STATUSES);
export const claimReasonEnum = pgEnum('claim_reason', CLAIM_REASONS);
export const claimStatusEnum = pgEnum('claim_status', CLAIM_STATUSES);
export const claimPayerEnum = pgEnum('claim_payer', CLAIM_PAYERS);
export const collectionStatusEnum = pgEnum('collection_status', COLLECTION_STATUSES);
export const withdrawalStatusEnum = pgEnum('withdrawal_status', WITHDRAWAL_STATUSES);
export const leadKindEnum = pgEnum('lead_kind', LEAD_KINDS);
export const leadStatusEnum = pgEnum('lead_status', LEAD_STATUSES);

const timestamps = {
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
};

export const users = pgTable('users', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  phone: text('phone').notNull().unique(),
  name: text('name'),
  role: roleEnum('role').notNull(),
  status: userStatusEnum('status').notNull().default('active'),
  /** The person asked, from the app, for their account to be deleted. */
  deletionRequestedAt: timestamp('deletion_requested_at', { withTimezone: true }),
  /** Personal details erased; money and order records kept without them. */
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  /** The terms version this person last accepted in the app, and when. Sellers must accept before ordering. */
  termsAcceptedVersion: integer('terms_accepted_version'),
  termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }),
  /** scrypt: "scrypt$N$r$p$salt$hash", base64url parts. Null until the person sets one. */
  passwordHash: text('password_hash'),
  /** Signed in with an SMS code or a temporary password: must choose a new password first. */
  mustChangePassword: boolean('must_change_password').notNull().default(false),
  passwordChangedAt: timestamp('password_changed_at', { withTimezone: true }),
  /** Their own invite code, made the first time they open the invite screen. */
  inviteCode: text('invite_code').unique(),
  ...timestamps,
});

export const sellerProfiles = pgTable('seller_profiles', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  shopName: text('shop_name'),
  sellerType: sellerTypeEnum('seller_type'),
  pageUrl: text('page_url'),
  /** A special delivery price for this seller, such as a launch discount. */
  deal: jsonb('deal').$type<SellerDeal>(),
  /** The weekly automatic bank payout. */
  autoPayout: jsonb('auto_payout').$type<AutoPayout>(),
  /** Where bank payouts go. */
  payoutBankName: text('payout_bank_name'),
  payoutAccountName: text('payout_account_name'),
  payoutAccountNumber: text('payout_account_number'),
  ...timestamps,
});

export const driverProfiles = pgTable(
  'driver_profiles',
  {
    userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
    vehicleType: vehicleTypeEnum('vehicle_type'),
    plate: text('plate'),
    vehicleModel: text('vehicle_model'),
    nationalId: text('national_id'),
    licenceNumber: text('licence_number'),
    /** When the ID card, driving licence and vehicle papers end (YYYY-MM-DD). */
    idExpiresOn: date('id_expires_on'),
    licenceExpiresOn: date('licence_expires_on'),
    vehiclePapersExpiresOn: date('vehicle_papers_expires_on'),
    notes: text('notes'),
    /** When the driver asked to join from the app. */
    joinRequestedAt: timestamp('join_requested_at', { withTimezone: true }),
    registeredAt: timestamp('registered_at', { withTimezone: true }),
    registeredBy: uuid('registered_by').references(() => users.id),
    suspendedReason: text('suspended_reason'),
    /** Paused by the give-back rule: no orders until then. */
    pausedUntil: timestamp('paused_until', { withTimezone: true }),
    /** When the last pause started: give-backs before it don't count again. */
    pausedAt: timestamp('paused_at', { withTimezone: true }),
    /** Receiving offers now. */
    online: boolean('online').notNull().default(false),
    onlineSince: timestamp('online_since', { withTimezone: true }),
    /** The phone's last reported position. */
    lastLat: doublePrecision('last_lat'),
    lastLng: doublePrecision('last_lng'),
    lastAccuracy: real('last_accuracy'),
    lastLocationAt: timestamp('last_location_at', { withTimezone: true }),
    /** Cash held for Wasly (dirhams), kept in step with the ledger; negative when Wasly owes the driver. */
    cashOwed: integer('cash_owed').notNull().default(0),
    /** Since when the driver has owed cash: the settlement deadline counts from here. */
    cashOwedSince: timestamp('cash_owed_since', { withTimezone: true }),
    /** The driver lets their milestone cards show the full name; otherwise the first name only. */
    cardFullName: boolean('card_full_name').notNull().default(false),
    /** When the driver finished the practice delivery in the app. */
    practiceDoneAt: timestamp('practice_done_at', { withTimezone: true }),
    ...timestamps,
  },
  // Dispatch looks for online drivers near a pickup.
  (t) => [index('driver_profiles_online_pos_idx').on(t.lastLat, t.lastLng).where(sql`online`)],
);

/** Face ID / fingerprint sign-in on one phone: the phone keeps the secret behind its own lock. */
export const deviceKeys = pgTable(
  'device_keys',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    secretHash: text('secret_hash').notNull(),
    label: text('label').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  },
  (t) => [index('device_keys_user_idx').on(t.userId)],
);

/** Passkeys for the dashboard (Face ID, Touch ID, Windows Hello, a security key). */
export const passkeys = pgTable(
  'passkeys',
  {
    /** The credential id, base64url. */
    id: text('id').primaryKey(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    /** The public key, base64url. */
    publicKey: text('public_key').notNull(),
    counter: integer('counter').notNull().default(0),
    transports: jsonb('transports').$type<string[]>(),
    label: text('label').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
  },
  (t) => [index('passkeys_user_idx').on(t.userId)],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    /** Signed in with an SMS code to reset a forgotten password: this session must choose a new one. */
    reset: boolean('reset').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('refresh_tokens_user_idx').on(t.userId)],
);

/** Each finished pilot week's scorecard, saved when the week closes so its numbers never change. */
export const pilotReports = pgTable('pilot_reports', {
  /** The Saturday that starts the week. */
  weekStart: text('week_start').primaryKey(),
  data: jsonb('data').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

/** Errors from the API, the apps and the web pages, one row per kind of error: repeats add to its count. */
export const errorGroups = pgTable(
  'error_groups',
  {
    /** Hash of where the error came from, its message and its first stack line. */
    fingerprint: text('fingerprint').primaryKey(),
    source: text('source').notNull(),
    message: text('message').notNull(),
    /** The latest occurrence's stack and context (screen, app version, phone). */
    stack: text('stack'),
    context: jsonb('context').$type<Record<string, unknown>>(),
    count: integer('count').notNull().default(1),
    firstAt: timestamp('first_at', { withTimezone: true }).notNull().defaultNow(),
    lastAt: timestamp('last_at', { withTimezone: true }).notNull().defaultNow(),
    /** Marked fixed by staff; it opens again if it happens again. */
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
  },
  (t) => [index('error_groups_last_idx').on(t.lastAt)],
);

export const auditLog = pgTable(
  'audit_log',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    actorId: uuid('actor_id').references(() => users.id),
    action: text('action').notNull(),
    targetId: text('target_id'),
    data: jsonb('data'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('audit_log_created_idx').on(t.createdAt)],
);

/** Delivery zones drawn in the dashboard. Boundaries are GeoJSON polygons. */
export const zones = pgTable('zones', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  nameAr: text('name_ar').notNull(),
  nameEn: text('name_en').notNull(),
  color: text('color').notNull().default('#14B8A6'),
  polygon: jsonb('polygon').$type<GeoPolygon>().notNull(),
  active: boolean('active').notNull().default(true),
  sortOrder: integer('sort_order').notNull().default(100),
  ...timestamps,
});

/** Delivery price per pickup zone, drop-off zone and vehicle, in dirhams. */
export const zonePrices = pgTable(
  'zone_prices',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    fromZoneId: uuid('from_zone_id').notNull().references(() => zones.id, { onDelete: 'cascade' }),
    toZoneId: uuid('to_zone_id').notNull().references(() => zones.id, { onDelete: 'cascade' }),
    vehicle: vehicleTypeEnum('vehicle').notNull(),
    price: integer('price').notNull(),
    updatedBy: uuid('updated_by').references(() => users.id),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('zone_prices_pair_idx').on(t.fromZoneId, t.toZoneId, t.vehicle)],
);

/** Settings the super admin changes, one JSON value per key. */
export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const pickupAddresses = pgTable(
  'pickup_addresses',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    sellerId: uuid('seller_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    label: text('label').notNull(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    details: text('details'),
    isDefault: boolean('is_default').notNull().default(false),
    building: text('building'),
    /** The standing note every driver sees at this pickup. */
    note: text('note'),
    /** The branch's own phone. */
    phone: text('phone'),
    /** Opening hours; empty means none set (always open). */
    hours: jsonb('hours').$type<ShopHours>().notNull().default([]),
    storefrontPhotoId: uuid('storefront_photo_id'),
    /** Handling options ticked on every order from here. */
    handling: text('handling').array().$type<HandlingOption[]>().notNull().default(sql`'{}'::text[]`),
    ...timestamps,
  },
  (t) => [index('pickup_addresses_seller_idx').on(t.sellerId)],
);

export const orders = pgTable(
  'orders',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    number: serial('number').notNull().unique(),
    sellerId: uuid('seller_id').notNull().references(() => users.id),
    status: orderStatusEnum('status').notNull(),

    pickupLat: doublePrecision('pickup_lat').notNull(),
    pickupLng: doublePrecision('pickup_lng').notNull(),
    pickupZoneId: uuid('pickup_zone_id').notNull().references(() => zones.id),
    pickupDetails: text('pickup_details'),
    /** The saved address the order left from, and its name, note and phone as they were then. */
    pickupAddressId: uuid('pickup_address_id').references(() => pickupAddresses.id, { onDelete: 'set null' }),
    pickupLabel: text('pickup_label'),
    pickupNote: text('pickup_note'),
    pickupPhone: text('pickup_phone'),
    /** Where the driver really was at pickup, to suggest moving a pin that is off. */
    pickedUpLat: doublePrecision('picked_up_lat'),
    pickedUpLng: doublePrecision('picked_up_lng'),
    /** The customer's saved place the drop came from; the shop then sees only the area. */
    dropPlaceId: uuid('drop_place_id').references(() => savedPlaces.id, { onDelete: 'set null' }),
    /** Held until this time (the shop opens, later a delivery window); drivers get it a little before. */
    readyFrom: timestamp('ready_from', { withTimezone: true }),
    /** The delivery window the customer or the shop chose: soon, asr, maghrib or a slot. */
    windowKind: text('window_kind').$type<WindowKind>(),
    windowStart: timestamp('window_start', { withTimezone: true }),
    windowEnd: timestamp('window_end', { withTimezone: true }),
    windowBy: text('window_by').$type<'shop' | 'customer'>(),
    /** How to handle the parcel: fragile, no opening, try on and so on. */
    handling: text('handling').array().$type<HandlingOption[]>().notNull().default(sql`'{}'::text[]`),
    /** The shop's voice note for the driver, up to 20 seconds. */
    noteVoiceKey: text('note_voice_key'),
    noteVoiceSeconds: doublePrecision('note_voice_seconds'),
    /** Try at the door: the minutes and the fee chosen when ordering, when it started and how it ended. */
    tryMinutes: integer('try_minutes'),
    tryFee: integer('try_fee'),
    tryStartedAt: timestamp('try_started_at', { withTimezone: true }),
    tryOutcome: text('try_outcome').$type<TryOutcome>(),
    /** Kept some: pieces coming back, and the shop's answer to the amount (else accepted after the set hours). */
    tryPiecesBack: integer('try_pieces_back'),
    keptSomeAnswer: text('kept_some_answer').$type<'accepted' | 'disputed'>(),
    keptSomeAnsweredAt: timestamp('kept_some_answered_at', { withTimezone: true }),

    recipientName: text('recipient_name').notNull(),
    recipientPhone: text('recipient_phone').notNull(),
    dropLat: doublePrecision('drop_lat'),
    dropLng: doublePrecision('drop_lng'),
    dropZoneId: uuid('drop_zone_id').references(() => zones.id),
    dropLandmark: text('drop_landmark'),
    dropArea: text('drop_area'),
    dropDetails: text('drop_details'),
    /** Secret part of the recipient's link to drop their pin. */
    locationToken: text('location_token').unique(),
    locationSharedAt: timestamp('location_shared_at', { withTimezone: true }),
    /** Secret part of the recipient's tracking link. */
    trackToken: text('track_token').unique(),
    /** When the tracking link went to the recipient by SMS. */
    trackSmsAt: timestamp('track_sms_at', { withTimezone: true }),
    /** When the recipient was reminded by SMS to send their pin. */
    pinReminderAt: timestamp('pin_reminder_at', { withTimezone: true }),

    parcelSize: parcelSizeEnum('parcel_size').notNull(),
    pieces: integer('pieces').notNull().default(1),
    weightKg: real('weight_kg').notNull().default(0),
    description: text('description'),
    notes: text('notes'),
    vehicle: vehicleTypeEnum('vehicle').notNull(),

    paymentMethod: paymentMethodEnum('payment_method').notNull(),
    feePayer: feePayerEnum('fee_payer').notNull(),
    goodsAmount: integer('goods_amount').notNull().default(0),
    /** The price and money split at the time of ordering; null until the drop-off zone is known. */
    quote: jsonb('quote').$type<Quote>(),

    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelReason: text('cancel_reason'),
    cancellationFee: integer('cancellation_fee').notNull().default(0),

    driverId: uuid('driver_id').references(() => users.id),
    assignedAt: timestamp('assigned_at', { withTimezone: true }),
    /** When the search for a driver began, and which round of offers it is on. */
    dispatchStartedAt: timestamp('dispatch_started_at', { withTimezone: true }),
    dispatchRound: integer('dispatch_round').notNull().default(0),
    /** Set when no driver accepted in time; shown as an alert in the dashboard. */
    noDriverAt: timestamp('no_driver_at', { withTimezone: true }),

    /** The steps of the delivery. */
    arrivedPickupAt: timestamp('arrived_pickup_at', { withTimezone: true }),
    pickedUpAt: timestamp('picked_up_at', { withTimezone: true }),
    arrivedDropAt: timestamp('arrived_drop_at', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    failedAt: timestamp('failed_at', { withTimezone: true }),
    failReason: text('fail_reason'),
    returnedAt: timestamp('returned_at', { withTimezone: true }),
    /** The seller confirmed the returned parcel reached them (or said it didn't). */
    returnConfirmedAt: timestamp('return_confirmed_at', { withTimezone: true }),
    returnDisputedAt: timestamp('return_disputed_at', { withTimezone: true }),
    /** The recipient's 4-digit code, for high-value orders. */
    deliveryCode: text('delivery_code'),
    /** Cash the driver confirmed collecting at the door. */
    cashCollected: integer('cash_collected'),
    /** The recipient's rating of the delivery, from the tracking page. */
    ratingStars: integer('rating_stars'),
    ratingComment: text('rating_comment'),
    ratedAt: timestamp('rated_at', { withTimezone: true }),
    /** The seller's rating of the driver, from the seller app. */
    sellerRatingStars: integer('seller_rating_stars'),
    sellerRatingTags: jsonb('seller_rating_tags').$type<string[]>(),
    sellerRatingComment: text('seller_rating_comment'),
    sellerRatedAt: timestamp('seller_rated_at', { withTimezone: true }),
    /** Bank-transfer orders: finance confirms the money arrived, or refunds it. */
    transferConfirmedAt: timestamp('transfer_confirmed_at', { withTimezone: true }),
    transferConfirmedBy: uuid('transfer_confirmed_by').references(() => users.id),
    transferRef: text('transfer_ref'),
    transferRefundedAt: timestamp('transfer_refunded_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('orders_seller_idx').on(t.sellerId, t.createdAt),
    index('orders_status_idx').on(t.status),
    index('orders_driver_idx').on(t.driverId, t.status),
    /** A driver works one order at a time, even if two accepts race. */
    uniqueIndex('orders_one_job_per_driver').on(t.driverId).where(sql`status in ('assigned', 'picked_up', 'failed')`),
  ],
);

/** Each time an order is offered to a driver; the first to accept gets the order. */
export const orderOffers = pgTable(
  'order_offers',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    orderId: uuid('order_id').notNull().references(() => orders.id, { onDelete: 'cascade' }),
    driverId: uuid('driver_id').notNull().references(() => users.id),
    round: integer('round').notNull(),
    /** From the driver to the pickup when offered. */
    distanceMeters: integer('distance_meters').notNull(),
    status: offerStatusEnum('status').notNull().default('open'),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    respondedAt: timestamp('responded_at', { withTimezone: true }),
  },
  (t) => [
    uniqueIndex('order_offers_order_driver_idx').on(t.orderId, t.driverId, t.round),
    index('order_offers_driver_status_idx').on(t.driverId, t.status),
    index('order_offers_open_idx').on(t.status, t.expiresAt),
    /** One open offer per driver at a time. */
    uniqueIndex('order_offers_one_open_per_driver').on(t.driverId).where(sql`status = 'open'`),
  ],
);
export type OrderOfferRow = typeof orderOffers.$inferSelect;

/**
 * Photos, stored as files outside the database (see files/file-store.ts).
 * Uploaded before the order exists, then attached to it; unattached ones are deleted after a day.
 */
export const photos = pgTable(
  'photos',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    kind: photoKindEnum('kind').notNull(),
    uploadedBy: uuid('uploaded_by').notNull().references(() => users.id),
    orderId: uuid('order_id').references(() => orders.id),
    /** A driver's document photo, taken by staff at the office. */
    driverId: uuid('driver_id').references(() => users.id),
    /** A photo sent in a support conversation. */
    ticketId: uuid('ticket_id'),
    /** A shop's storefront photo, kept while the address uses it. */
    addressId: uuid('address_id').references(() => pickupAddresses.id, { onDelete: 'set null' }),
    storageKey: text('storage_key').notNull().unique(),
    bytes: integer('bytes').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('photos_order_idx').on(t.orderId),
    index('photos_driver_idx').on(t.driverId),
    index('photos_unattached_idx').on(t.createdAt).where(sql`${t.orderId} is null and ${t.driverId} is null and ${t.ticketId} is null`),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type ZoneRow = typeof zones.$inferSelect;
export type OrderRow = typeof orders.$inferSelect;
export type AddressRow = typeof pickupAddresses.$inferSelect;
export type PhotoRow = typeof photos.$inferSelect;

/** What happened to an order and when: the timeline staff, sellers and drivers see. */
export const orderEvents = pgTable(
  'order_events',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    orderId: uuid('order_id').notNull().references(() => orders.id, { onDelete: 'cascade' }),
    type: orderEventEnum('type').notNull(),
    actorId: uuid('actor_id').references(() => users.id),
    data: jsonb('data').$type<Record<string, unknown>>(),
    at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('order_events_order_idx').on(t.orderId, t.at)],
);
export type OrderEventRow = typeof orderEvents.$inferSelect;

/** Phones that receive push notifications. A token belongs to the last user who signed in on that phone. */
export const pushTokens = pgTable(
  'push_tokens',
  {
    token: text('token').primaryKey(),
    userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    app: text('app').notNull(),
    lang: text('lang').notNull().default('ar'),
    platform: text('platform').notNull(),
    /** This phone's build has the offer chime. */
    offerSound: boolean('offer_sound').notNull().default(false),
    /** How this phone shows an order's card: 'tag', 'live', or null for plain notifications. */
    orderCard: text('order_card').$type<'tag' | 'live'>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    seenAt: timestamp('seen_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('push_tokens_user_idx').on(t.userId)],
);

/** Contracts drivers signed at the office, with the exact text of the day. */
export const driverContracts = pgTable(
  'driver_contracts',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    driverId: uuid('driver_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    version: integer('version').notNull(),
    textAr: text('text_ar').notNull(),
    textEn: text('text_en').notNull().default(''),
    signaturePhotoId: uuid('signature_photo_id').notNull().references(() => photos.id),
    witnessedBy: uuid('witnessed_by').references(() => users.id),
    signedAt: timestamp('signed_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('driver_contracts_driver_idx').on(t.driverId, t.signedAt)],
);

/** Messages in an order's two conversations: seller with driver, driver with recipient. */
export const messages = pgTable(
  'messages',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    orderId: uuid('order_id').notNull().references(() => orders.id, { onDelete: 'cascade' }),
    thread: chatThreadEnum('thread').notNull(),
    fromRole: chatRoleEnum('from_role').notNull(),
    /** Null for the recipient, who has no account. */
    fromUserId: uuid('from_user_id').references(() => users.id),
    kind: chatKindEnum('kind').notNull(),
    text: text('text'),
    photoId: uuid('photo_id').references(() => photos.id),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    /** A voice note: where the file is kept, and its length. */
    voiceKey: text('voice_key'),
    voiceSeconds: doublePrecision('voice_seconds'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('messages_order_thread_idx').on(t.orderId, t.thread, t.createdAt)],
);

/** When each side last read a conversation, for unread counts. */
export const chatReads = pgTable(
  'chat_reads',
  {
    orderId: uuid('order_id').notNull().references(() => orders.id, { onDelete: 'cascade' }),
    thread: chatThreadEnum('thread').notNull(),
    role: chatRoleEnum('role').notNull(),
    readAt: timestamp('read_at', { withTimezone: true }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.orderId, t.thread, t.role] })],
);

/**
 * The ledger: every movement of money is a transaction of entries that add up
 * to zero. Balances are sums; nothing is ever edited or deleted, only corrected.
 */
export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    txId: uuid('tx_id').notNull(),
    kind: ledgerKindEnum('kind').notNull(),
    account: ledgerAccountEnum('account').notNull(),
    /** The driver or seller the account belongs to. */
    partyId: uuid('party_id').references(() => users.id),
    orderId: uuid('order_id').references(() => orders.id),
    amount: integer('amount').notNull(),
    actorId: uuid('actor_id').references(() => users.id),
    /** A bank reference or receipt number. */
    ref: text('ref'),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('ledger_party_idx').on(t.account, t.partyId, t.createdAt),
    index('ledger_order_idx').on(t.orderId),
    index('ledger_tx_idx').on(t.txId),
    // An order's fee or delivery is posted once, however often a step is retried.
    // Adjustments and claims can repeat. Kinds are listed, so the index never names a just-added enum value.
    uniqueIndex('ledger_order_once')
      .on(t.orderId, t.kind, t.account)
      .where(
        sql`${t.orderId} is not null and ${t.kind} in ('delivery', 'transfer_received', 'transfer_refund', 'cancellation_fee', 'return_fee', 'waiting_fee', 'settlement', 'payout', 'deposit')`,
      ),
  ],
);
export type LedgerRow = typeof ledgerEntries.$inferSelect;

/** A request for help, or a seller's claim for compensation, and its conversation with support. */
export const supportTickets = pgTable(
  'support_tickets',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    number: serial('number').notNull().unique(),
    openerRole: chatRoleEnum('opener_role').notNull(),
    /** The seller or driver it is for; null for a recipient, who has no account. */
    userId: uuid('user_id').references(() => users.id),
    /** A recipient's phone, from the order. */
    phone: text('phone'),
    orderId: uuid('order_id').references(() => orders.id),
    category: supportCategoryEnum('category').notNull(),
    subject: text('subject').notNull(),
    status: ticketStatusEnum('status').notNull().default('open'),
    assignedTo: uuid('assigned_to').references(() => users.id),
    claimReason: claimReasonEnum('claim_reason'),
    claimAmount: integer('claim_amount'),
    claimStatus: claimStatusEnum('claim_status'),
    claimApproved: integer('claim_approved'),
    claimPayer: claimPayerEnum('claim_payer'),
    claimNote: text('claim_note'),
    claimDecidedBy: uuid('claim_decided_by').references(() => users.id),
    claimDecidedAt: timestamp('claim_decided_at', { withTimezone: true }),
    /** Who wrote last, so the team sees whose turn it is. */
    lastFrom: chatRoleEnum('last_from').notNull(),
    lastMessageAt: timestamp('last_message_at', { withTimezone: true }).notNull().defaultNow(),
    userReadAt: timestamp('user_read_at', { withTimezone: true }),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    ...timestamps,
  },
  (t) => [
    index('support_tickets_user_idx').on(t.userId, t.lastMessageAt),
    index('support_tickets_status_idx').on(t.status, t.lastMessageAt),
    index('support_tickets_order_idx').on(t.orderId),
  ],
);

export const supportMessages = pgTable(
  'support_messages',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    ticketId: uuid('ticket_id').notNull().references(() => supportTickets.id, { onDelete: 'cascade' }),
    fromRole: chatRoleEnum('from_role').notNull(),
    fromUserId: uuid('from_user_id').references(() => users.id),
    /** A note between staff; the customer never sees it. */
    internal: boolean('internal').notNull().default(false),
    kind: chatKindEnum('kind').notNull(),
    text: text('text'),
    photoId: uuid('photo_id').references(() => photos.id),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    voiceKey: text('voice_key'),
    voiceSeconds: doublePrecision('voice_seconds'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('support_messages_ticket_idx').on(t.ticketId, t.createdAt)],
);
export type TicketRow = typeof supportTickets.$inferSelect;

/**
 * A driver who did not hand in the cash they collected on time (contract, clause 6): the three
 * notices, a payment plan if the office agreed one, and the move to legal action.
 */
export const collectionCases = pgTable(
  'collection_cases',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    number: serial('number').notNull().unique(),
    driverId: uuid('driver_id')
      .notNull()
      .references(() => users.id),
    status: collectionStatusEnum('status').notNull().default('notices'),
    /** When the hand-in deadline passed. */
    openedAt: timestamp('opened_at', { withTimezone: true }).notNull(),
    /** Since when the driver has held cash without coming back to zero: the statement starts here. */
    owedSince: timestamp('owed_since', { withTimezone: true }),
    amountAtOpen: integer('amount_at_open').notNull(),
    /** When the next notice, or the move to "ready", is due. Null on a plan or once ready. */
    nextAt: timestamp('next_at', { withTimezone: true }),
    planNote: text('plan_note'),
    planBy: uuid('plan_by').references(() => users.id),
    planAt: timestamp('plan_at', { withTimezone: true }),
    readyAt: timestamp('ready_at', { withTimezone: true }),
    lawyerAt: timestamp('lawyer_at', { withTimezone: true }),
    lawyerBy: uuid('lawyer_by').references(() => users.id),
    lawyerNote: text('lawyer_note'),
    settledAt: timestamp('settled_at', { withTimezone: true }),
    settledNote: text('settled_note'),
    ...timestamps,
  },
  // One open case per driver at a time.
  (t) => [uniqueIndex('collection_cases_open_idx').on(t.driverId).where(sql`status <> 'settled'`)],
);

export const collectionNotices = pgTable(
  'collection_notices',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    caseId: uuid('case_id')
      .notNull()
      .references(() => collectionCases.id),
    number: integer('number').notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull(),
    amount: integer('amount').notNull(),
    deadline: timestamp('deadline', { withTimezone: true }),
    text: text('text').notNull(),
    smsSent: boolean('sms_sent').notNull().default(false),
  },
  (t) => [uniqueIndex('collection_notices_case_number_idx').on(t.caseId, t.number)],
);

/**
 * A seller's withdrawal: asked for in the app after delivery, prepared by the office,
 * collected in cash at the office. The ledger moves only when it is paid.
 */
export const withdrawals = pgTable(
  'withdrawals',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => users.id),
    amount: integer('amount').notNull(),
    status: withdrawalStatusEnum('status').notNull().default('requested'),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull().defaultNow(),
    readyAt: timestamp('ready_at', { withTimezone: true }),
    readyBy: uuid('ready_by').references(() => users.id),
    paidAt: timestamp('paid_at', { withTimezone: true }),
    paidBy: uuid('paid_by').references(() => users.id),
    /** What was paid: the balance can shrink after the request (a return fee). */
    paidAmount: integer('paid_amount'),
    cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
    cancelledBy: uuid('cancelled_by').references(() => users.id),
    note: text('note'),
    /* Bank payouts */
    channel: text('channel').$type<PayoutChannel>().notNull().default('cash'),
    bankAccountId: uuid('bank_account_id'),
    fee: integer('fee').notNull().default(0),
    /** What came out of each of the shop's two balances at the request, to put back the same way. */
    fromCash: integer('from_cash').notNull().default(0),
    fromBank: integer('from_bank').notNull().default(0),
    preparedAt: timestamp('prepared_at', { withTimezone: true }),
    preparedBy: uuid('prepared_by').references(() => users.id),
    approvedAt: timestamp('approved_at', { withTimezone: true }),
    approvedBy: uuid('approved_by').references(() => users.id),
    /** Big amounts: the super admin's approval as well. */
    superApprovedAt: timestamp('super_approved_at', { withTimezone: true }),
    superApprovedBy: uuid('super_approved_by').references(() => users.id),
    batchId: uuid('batch_id'),
    sentAt: timestamp('sent_at', { withTimezone: true }),
    returnedAt: timestamp('returned_at', { withTimezone: true }),
    /** Reasons a person must look before approving (fraud rules). */
    flags: text('flags').array().notNull().default(sql`'{}'::text[]`),
    /** Made by the weekly automatic payout. */
    auto: boolean('auto').notNull().default(false),
  },
  (t) => [
    // One open cash withdrawal per seller at a time; bank payouts are held by the balance lock instead.
    uniqueIndex('withdrawals_open_idx').on(t.sellerId).where(sql`status in ('requested', 'ready') and channel = 'cash'`),
    index('withdrawals_bank_open_idx').on(t.status).where(sql`channel = 'bank'`),
    index('withdrawals_seller_idx').on(t.sellerId, t.requestedAt),
  ],
);

export const bankAccountStatusEnum = pgEnum('bank_account_status', BANK_ACCOUNT_STATUSES);

/**
 * A shop's bank account for payouts. A change adds a row and marks the old one replaced,
 * so the history stays. Money goes only to a verified account past its hold time.
 */
export const sellerBankAccounts = pgTable(
  'seller_bank_accounts',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => users.id),
    iban: text('iban').notNull(),
    holderName: text('holder_name').notNull(),
    status: bankAccountStatusEnum('status').notNull().default('name_check'),
    holdUntil: timestamp('hold_until', { withTimezone: true }).notNull(),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid('created_by').references(() => users.id),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewedBy: uuid('reviewed_by').references(() => users.id),
    replacedAt: timestamp('replaced_at', { withTimezone: true }),
  },
  (t) => [
    // One current account per shop.
    uniqueIndex('seller_bank_accounts_current_idx').on(t.sellerId).where(sql`replaced_at is null`),
    index('seller_bank_accounts_seller_idx').on(t.sellerId, t.createdAt),
  ],
);

/** "Call me" from the website: a seller or driver who left their number. */
export const leads = pgTable(
  'leads',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    kind: leadKindEnum('kind').notNull(),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    extra: text('extra').notNull().default(''),
    /** The invite link they came through. */
    inviteCode: text('invite_code'),
    status: leadStatusEnum('status').notNull().default('new'),
    note: text('note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    handledAt: timestamp('handled_at', { withTimezone: true }),
    handledBy: uuid('handled_by').references(() => users.id),
  },
  (t) => [index('leads_status_idx').on(t.status, t.createdAt)],
);

export const batchStatusEnum = pgEnum('batch_status', BATCH_STATUSES);

/** A day's bank payouts, closed at the cut-off, sent to the bank as one file. */
export const payoutBatches = pgTable('payout_batches', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  number: serial('number').notNull().unique(),
  status: batchStatusEnum('status').notNull().default('closed'),
  count: integer('count').notNull(),
  total: integer('total').notNull(),
  closedAt: timestamp('closed_at', { withTimezone: true }).notNull().defaultNow(),
  /** Null when the cut-off closed it by itself. */
  closedBy: uuid('closed_by').references(() => users.id),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  sentBy: uuid('sent_by').references(() => users.id),
  bankRef: text('bank_ref'),
  note: text('note'),
});

/** An uploaded bank statement. */
export const bankStatements = pgTable('bank_statements', {
  id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
  fileName: text('file_name').notNull(),
  bank: text('bank').notNull(),
  uploadedBy: uuid('uploaded_by').references(() => users.id),
  uploadedAt: timestamp('uploaded_at', { withTimezone: true }).notNull().defaultNow(),
  lines: integer('lines').notNull().default(0),
  repeated: integer('repeated').notNull().default(0),
});

/**
 * One line of a bank statement. Its hash (date, amount, text, and its place among identical lines)
 * is unique, so a file uploaded twice, or two statements that overlap, count each line once.
 */
export const bankStatementLines = pgTable(
  'bank_statement_lines',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    statementId: uuid('statement_id')
      .notNull()
      .references(() => bankStatements.id),
    hash: text('hash').notNull(),
    date: text('date').notNull(),
    description: text('description').notNull(),
    reference: text('reference'),
    amount: integer('amount').notNull(),
    match: text('match').$type<StatementMatch>(),
    matchId: uuid('match_id'),
    matchedAt: timestamp('matched_at', { withTimezone: true }),
    matchedBy: uuid('matched_by').references(() => users.id),
    why: text('why'),
  },
  (t) => [uniqueIndex('bank_statement_lines_hash_idx').on(t.hash), index('bank_statement_lines_open_idx').on(t.statementId).where(sql`match is null`)],
);

/**
 * A customer's saved door, by phone number, for orders from any shop. Saved only when the customer
 * ticks the box on the pin page. Shops never get the point: only the area name and "verified".
 */
export const savedPlaces = pgTable(
  'saved_places',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    phone: text('phone').notNull(),
    name: text('name').notNull(),
    lat: doublePrecision('lat').notNull(),
    lng: doublePrecision('lng').notNull(),
    zoneId: uuid('zone_id'),
    area: text('area'),
    details: text('details'),
    consentAt: timestamp('consent_at', { withTimezone: true }).notNull().defaultNow(),
    /** A delivery ended close to it. */
    verifiedAt: timestamp('verified_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('saved_places_phone_idx').on(t.phone), uniqueIndex('saved_places_phone_name_idx').on(t.phone, t.name)],
);

/** A driver's tip for the next driver to a saved place ("blue gate, call first"). Shops never see them. */
export const doorTips = pgTable(
  'door_tips',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    placeId: uuid('place_id')
      .notNull()
      .references(() => savedPlaces.id, { onDelete: 'cascade' }),
    driverId: uuid('driver_id').references(() => users.id, { onDelete: 'set null' }),
    orderId: uuid('order_id'),
    text: text('text').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('door_tips_place_idx').on(t.placeId, t.createdAt)],
);

/** The shops that have delivered to a phone: only these may send straight to its one saved place. */
export const phoneShops = pgTable(
  'phone_shops',
  {
    phone: text('phone').notNull(),
    sellerId: uuid('seller_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    firstAt: timestamp('first_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.phone, t.sellerId] })],
);

/** Cards worth sharing: a shop's month, and milestones. Each is earned once; the link is its only key. */
export const shareCards = pgTable(
  'share_cards',
  {
    token: text('token').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<CardKind>().notNull(),
    /** YYYY-MM, the week's Saturday, or the count. */
    period: text('period').notNull(),
    /** A month's numbers as they stood when the card was made. */
    month: jsonb('month').$type<ShopMonth>(),
    earnedAt: timestamp('earned_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('share_cards_once_idx').on(t.userId, t.kind, t.period), index('share_cards_earned_idx').on(t.earnedAt)],
);

/** WhatsApp messages we sent, for delivery status, the text that goes instead, and the monthly report. No message text is kept once it is settled. */
export const whatsappMessages = pgTable(
  'whatsapp_messages',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    /** WhatsApp's id for the message; null until Meta accepts it. */
    wamid: text('wamid').unique(),
    phone: text('phone').notNull(),
    /** WhatsApp's own id for the person, for when Meta leaves the number out. */
    waUserId: text('wa_user_id'),
    orderId: uuid('order_id').references(() => orders.id, { onDelete: 'set null' }),
    /** A WhatsappType, or 'reply'. */
    type: text('type').notNull(),
    template: text('template'),
    /** queued, sent, delivered, read or failed. */
    status: text('status').notNull().default('queued'),
    errorCode: integer('error_code'),
    /** The text message waiting to go if this one is not delivered. */
    fallbackText: text('fallback_text'),
    fallbackAt: timestamp('fallback_at', { withTimezone: true }),
    textSent: boolean('text_sent').notNull().default(false),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('whatsapp_messages_phone_idx').on(t.phone, t.createdAt),
    index('whatsapp_messages_user_idx').on(t.waUserId),
    index('whatsapp_messages_created_idx').on(t.createdAt),
    index('whatsapp_messages_waiting_idx').on(t.createdAt).where(sql`fallback_text is not null and fallback_at is null`),
  ],
);

/** People who asked for text messages only. */
export const whatsappOptOuts = pgTable('whatsapp_opt_outs', {
  phone: text('phone').primaryKey(),
  at: timestamp('at', { withTimezone: true }).notNull().defaultNow(),
});

/**
 * One person who joined with a code. The amounts are copied from Settings on the day they
 * joined, so a later change never touches a reward already promised.
 */
export const invites = pgTable(
  'invites',
  {
    id: uuid('id').primaryKey().default(sql`gen_random_uuid()`),
    inviterId: uuid('inviter_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    inviteeId: uuid('invitee_id').notNull().unique().references(() => users.id, { onDelete: 'cascade' }),
    kind: leadKindEnum('kind').notNull(),
    rewardInviter: integer('reward_inviter').notNull(),
    rewardInvitee: integer('reward_invitee').notNull(),
    deliveries: integer('deliveries').notNull(),
    days: integer('days').notNull(),
    monthlyMax: integer('monthly_max').notNull(),
    /** 'expired' is worked out from the days, not stored. */
    status: text('status').$type<'open' | 'held' | 'done' | 'cancelled'>().notNull().default('open'),
    paidInviter: integer('paid_inviter'),
    paidInvitee: integer('paid_invitee'),
    doneAt: timestamp('done_at', { withTimezone: true }),
    /** Why the office held or cancelled it. */
    reason: text('reason'),
    decidedBy: uuid('decided_by').references(() => users.id),
    /** The new person's phone, scrambled with the server's key: one code per number, even after the account is deleted. */
    phoneHash: text('phone_hash'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('invites_inviter_idx').on(t.inviterId, t.createdAt), index('invites_phone_hash_idx').on(t.phoneHash)],
);
