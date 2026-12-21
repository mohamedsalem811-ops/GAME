import { z } from 'zod';
import { distanceMeters, LatLng } from './geo';
import type { OrderStatus } from './orders';
import type { PaymentMethod, VehicleType } from './pricing';

/** Where the order is, in the recipient's words. */
export const TRACK_STAGES = [
  /** The recipient has not dropped their pin yet. */
  'waiting_location',
  /** Looking for a driver. */
  'finding_driver',
  /** A driver is going to the shop. */
  'to_pickup',
  /** The driver has the parcel and is on the way. */
  'on_the_way',
  /** The driver is at the door. */
  'arrived',
  'delivered',
  /** Delivery failed; the parcel goes back to the shop. */
  'not_delivered',
  'cancelled',
] as const;
export type TrackStage = (typeof TRACK_STAGES)[number];

export function trackStage(o: { status: OrderStatus; arrivedDropAt: Date | string | null }): TrackStage {
  switch (o.status) {
    case 'awaiting_location':
      return 'waiting_location';
    case 'pending':
      return 'finding_driver';
    case 'assigned':
      return 'to_pickup';
    case 'picked_up':
      return o.arrivedDropAt ? 'arrived' : 'on_the_way';
    case 'delivered':
      return 'delivered';
    case 'failed':
    case 'returned':
      return 'not_delivered';
    default:
      return 'cancelled';
  }
}

/** Streets are not straight lines, and Tripoli traffic is slow: a rough, honest estimate. */
const ROAD_FACTOR = 1.35;
const CITY_KMH: Record<VehicleType, number> = { motorbike: 24, car: 20, van: 18, truck: 16 };

/** Minutes to cover a straight-line distance by road, rounded up, never below 1. */
export function etaMinutes(meters: number, vehicle: VehicleType): number {
  const km = (meters * ROAD_FACTOR) / 1000;
  return Math.max(1, Math.ceil((km / CITY_KMH[vehicle]) * 60));
}

/**
 * How far along the road line the order is, from 0 (at the shop) to 1 (at the door).
 * Before pickup the driver is still coming to the shop, so the line stays at its start.
 */
export function trackProgress(stage: TrackStage, from: LatLng | null, driver: LatLng | null, to: LatLng | null): number {
  if (stage === 'delivered' || stage === 'arrived') return 1;
  if (stage !== 'on_the_way') return stage === 'to_pickup' ? 0.05 : 0;
  if (!from || !driver || !to) return 0.5;
  const total = distanceMeters(from, to);
  if (total < 50) return 0.9;
  const left = Math.min(total, distanceMeters(driver, to));
  return Math.min(0.95, Math.max(0.1, 1 - left / total));
}

/** The driver as the recipient sees them: first name, vehicle, and a number to call while on the job. */
export interface TrackDriver {
  firstName: string | null;
  vehicleType: VehicleType | null;
  vehicleModel: string | null;
  plate: string | null;
  /** Only while the order is on its way. */
  phone: string | null;
}

export interface TrackView {
  code: string;
  shopName: string | null;
  stage: TrackStage;
  status: OrderStatus;
  recipientFirstName: string;
  /** While waiting for the pin: the token of the pin page. */
  pinToken: string | null;
  /** Cash to prepare at the door, in dirhams; null when nothing is due or the price is not known yet. */
  toPay: number | null;
  paymentMethod: PaymentMethod;
  /** For valuable orders, while on the way: read it to the driver at the door. */
  deliveryCode: string | null;
  driver: TrackDriver | null;
  /** The driver's position, only once they have the parcel and until it is handed over. */
  driverAt: (LatLng & { at: string }) | null;
  drop: LatLng | null;
  /** 0 to 1 along the road line from the shop to the door. */
  progress: number;
  etaMinutes: number | null;
  /** When each step happened. */
  steps: { stage: TrackStage; at: string }[];
  rating: { stars: number; comment: string | null } | null;
  canRate: boolean;
  /** Whether the recipient can message the driver now, and how many messages they haven't read. */
  chatOpen: boolean;
  chatUnread: number;
  /** Paid by bank transfer: how much, to which account, and whether it arrived. */
  transfer: import('./finance').TransferInfo | null;
  /** The shop's rules for this parcel, shown as plain sentences. */
  handling?: import('./orders').HandlingOption[];
  /** The shop is closed: it leaves when it opens. */
  readyFrom?: string | null;
  /** When the customer will be home. */
  window?: import('./windows').OrderWindow | null;
  /** The choices, while it can still change. */
  windows?: import('./windows').WindowChoices | null;
  /** Try at the door: how long the driver waits. */
  tryMinutes?: number | null;
  /** While the customer is trying it on: when the wait started. */
  tryStartedAt?: string | null;
}

export const ratingSchema = z.object({
  stars: z.number().int().min(1).max(5),
  comment: z.string().trim().max(500).optional(),
});
export type RatingInput = z.input<typeof ratingSchema>;

/** What the seller can say about the driver, with the stars. */
export const SELLER_RATING_TAGS = ['on_time', 'careful', 'polite', 'late', 'careless', 'rude', 'hard_to_reach'] as const;
export type SellerRatingTag = (typeof SELLER_RATING_TAGS)[number];
/** Days after delivery (or the return) in which the seller can rate the driver. */
export const SELLER_RATING_DAYS = 7;
export const sellerRatingSchema = z.object({
  stars: z.number().int().min(1).max(5),
  tags: z.array(z.enum(SELLER_RATING_TAGS)).max(4).default([]),
  comment: z.string().trim().max(300).optional(),
});

/** What the seller app shows while the driver is on the way. */
export interface SellerLiveView {
  stage: TrackStage;
  driverAt: (LatLng & { at: string }) | null;
  progress: number;
  /** To the shop before pickup, to the door after. */
  etaMinutes: number | null;
  /** Meters left to the next stop. */
  metersLeft: number | null;
  /** Unread messages from the driver. */
  unread: number;
}
