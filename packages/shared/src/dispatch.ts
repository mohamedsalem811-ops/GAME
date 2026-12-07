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
});
export type DispatchSettings = z.infer<typeof dispatchSettingsSchema>;

export const DEFAULT_DISPATCH_SETTINGS: DispatchSettings = {
  offerSeconds: 30,
  driversPerRound: 3,
  startRadiusKm: 3,
  radiusStepKm: 3,
  maxRadiusKm: 15,
  alertAfterMinutes: 5,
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
  vehicle: VehicleType;
  parcel: { size: ParcelSize; pieces: number; weightKg: number };
  photoUrl: string | null;
}

/** The order a driver is working on, once accepted. */
export interface DriverJobView {
  orderId: string;
  code: string;
  status: 'assigned' | 'picked_up';
  assignedAt: string;
  pickup: { lat: number; lng: number; details: string | null; zone: { nameAr: string; nameEn: string } | null };
  seller: { name: string | null; shopName: string | null; phone: string };
  drop: { lat: number | null; lng: number | null; details: string | null; landmark: string | null; area: string | null; zone: { nameAr: string; nameEn: string } | null };
  recipient: { name: string; phone: string };
  earnings: Dirhams;
  cashToCollect: Dirhams;
  parcel: { size: ParcelSize; pieces: number; weightKg: number; description: string | null };
  notes: string | null;
  photos: { id: string; url: string }[];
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
