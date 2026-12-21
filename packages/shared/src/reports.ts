import { z } from 'zod';
import type { Dirhams } from './money';

/** Reports cover whole days in Tripoli, from `from` to `to` inclusive. */
export const REPORT_MAX_DAYS = 366;
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const reportQuerySchema = z
  .object({ from: day, to: day })
  .refine((q) => q.from <= q.to, { message: 'from_after_to', path: ['from'] })
  .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 < REPORT_MAX_DAYS, { message: 'range_too_long', path: ['to'] });
export type ReportQuery = z.infer<typeof reportQuerySchema>;

/** Minutes, as medians; null when nothing was measured. */
export interface ReportTimes {
  /** From asking for a driver to a driver accepting. */
  toAssign: number | null;
  /** From accepting to picking up. */
  toPickup: number | null;
  /** From pickup to delivery. */
  onTheRoad: number | null;
  /** From the order to delivery. */
  total: number | null;
}

export interface ReportMoney {
  /** Wasly's net income booked in the period: its share of deliveries and fees, less claims it paid and adjustments. */
  revenue: Dirhams;
  revenueDeliveries: Dirhams;
  revenueFees: Dirhams;
  /** Claims Wasly paid (negative) and manual adjustments. */
  revenueOther: Dirhams;
  /** Delivery prices of delivered orders (after special prices). */
  deliveryValue: Dirhams;
  /** Goods value of delivered orders, collected for sellers. */
  goodsValue: Dirhams;
  /** What drivers earned on delivered orders. */
  driverEarnings: Dirhams;
  claimsApproved: Dirhams;
}

export interface ReportDay {
  date: string;
  orders: number;
  delivered: number;
  cancelled: number;
  failed: number;
  /** Null when the reader may not see money. */
  revenue: Dirhams | null;
}

export interface ReportView {
  from: string;
  to: string;
  totals: {
    orders: number;
    delivered: number;
    cancelled: number;
    /** Failed or returned. */
    failed: number;
    /** Still moving or waiting. */
    open: number;
    /** Delivered out of those that finished (delivered, failed or returned); null with none. */
    successRate: number | null;
    activeSellers: number;
    newSellers: number;
    activeDrivers: number;
    rating: number | null;
    ratings: number;
  };
  times: ReportTimes;
  /** Null for roles that do not see money. */
  money: ReportMoney | null;
  days: ReportDay[];
  /** Orders by hour of day in Tripoli, 0–23. */
  hours: number[];
  /** Orders by weekday (0 = Saturday) and hour, for planning shifts. */
  week: number[][];
  /** Pickup zones where orders were cancelled after no driver was found, the most first. */
  noDriver: { id: string | null; nameAr: string | null; nameEn: string | null; orders: number }[];
  zones: { id: string | null; nameAr: string | null; nameEn: string | null; orders: number; delivered: number }[];
  sellers: { id: string; name: string | null; orders: number; delivered: number; deliveryValue: Dirhams }[];
  drivers: { id: string; name: string | null; phone: string; delivered: number; failed: number; rating: number | null; earnings: Dirhams; onTheRoad: number | null; sentLater: number }[];
  support: { opened: number; resolved: number; firstReply: number | null; claims: number; claimsApproved: number };
}
