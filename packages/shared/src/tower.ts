import { z } from 'zod';
import type { Dirhams } from './money';
import type { HandlingOption, OrderStatus } from './orders';
import type { PaymentMethod, VehicleType } from './pricing';

/**
 * The control tower: every active order and driver on one screen, and the few
 * orders that need a person. Everything else runs on its own.
 */

/** Things that need a person, most urgent first. */
export const TOWER_ALERTS = [
  /** No driver accepted after the alert time. */
  'no_driver',
  /** The delivery failed; the driver is bringing the parcel back. */
  'failed',
  /** The driver's phone has not moved, or stopped reporting. */
  'stalled',
  /** The driver is at the drop-off and the recipient has not taken the parcel (usually no answer). */
  'drop_wait',
  /** Bank-transfer order: the driver is at the door and finance has not confirmed the money. */
  'transfer_wait',
  /** The driver is at the seller and has not picked up yet. */
  'pickup_wait',
  /** The recipient has not sent their location yet. */
  'pin_wait',
  /** A driver holds cash past the settlement deadline, or over the limit. */
  'driver_late',
  'driver_limit',
  /** A step the driver's phone saved with no signal was refused when it arrived: the order may not be where the driver thinks. */
  'step_refused',
  /** The order will miss the customer's delivery window, or has. */
  'window_late',
] as const;
export type TowerAlertKind = (typeof TOWER_ALERTS)[number];

export type TowerSeverity = 'urgent' | 'soon' | 'watch';

export interface TowerAlert {
  kind: TowerAlertKind;
  severity: TowerSeverity;
  /** When the problem started. */
  since: string;
  orderId: string | null;
  driverId: string | null;
  /** Extra numbers for the text, such as calls made. */
  data?: Record<string, number | string>;
}

/** Where an active order is, as the board's columns. */
export type TowerStage = 'searching' | 'to_pickup' | 'to_drop' | 'returning';

export interface TowerOrder {
  id: string;
  code: string;
  status: OrderStatus;
  stage: TowerStage;
  createdAt: string;
  assignedAt: string | null;
  arrivedPickupAt: string | null;
  pickedUpAt: string | null;
  arrivedDropAt: string | null;
  dispatchRound: number;
  /** Steps of this order that the driver's phone saved with no signal and sent later. */
  sentLater: number;
  vehicle: VehicleType;
  paymentMethod: PaymentMethod;
  /** Cash the driver takes at the door. */
  cashToCollect: Dirhams;
  seller: { id: string; name: string | null; shopName: string | null; phone: string };
  recipient: { name: string; phone: string };
  pickup: { lat: number; lng: number; zone: string | null };
  drop: { lat: number | null; lng: number | null; zone: string | null };
  driverId: string | null;
  /** Held until then (shown as "مجدول"); drivers get it shortly before. */
  readyFrom: string | null;
  /** When the customer will be home. */
  window?: { kind: import('./windows').WindowKind; start: string; end: string } | null;
  handling: HandlingOption[];
}

export interface TowerDriver {
  id: string;
  name: string | null;
  phone: string;
  vehicle: VehicleType | null;
  online: boolean;
  lat: number | null;
  lng: number | null;
  lastSeenAt: string | null;
  /** The order the driver is on. */
  orderId: string | null;
  cashOwed: Dirhams;
  blocked: 'limit' | 'late' | null;
}

export interface TowerView {
  at: string;
  kpis: {
    active: number;
    searching: number;
    onlineDrivers: number;
    freeDrivers: number;
    deliveredToday: number;
    /** Average minutes from order to pickup, today. */
    avgPickupMinutes: number | null;
    cashWithDrivers: Dirhams;
  };
  alerts: TowerAlert[];
  orders: TowerOrder[];
  drivers: TowerDriver[];
}

export const assignDriverSchema = z.object({ driverId: z.string().uuid() });

export const searchQuerySchema = z.object({ q: z.string().trim().min(1).max(80) });

export interface SearchResults {
  orders: { id: string; code: string; status: OrderStatus; recipientName: string; recipientPhone: string; createdAt: string }[];
  sellers: { id: string; name: string | null; shopName: string | null; phone: string }[];
  drivers: { id: string; name: string | null; phone: string; status: string }[];
}
