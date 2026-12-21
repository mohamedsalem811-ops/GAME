import { z } from 'zod';
import type { Dirhams } from './money';
import type { OrderStatus } from './orders';
import type { SellerDeal } from './pricing';

/** Managing sellers and drivers from the dashboard, and the audit log. */

export const sellerListSchema = z.object({
  q: z.string().trim().max(80).optional(),
  status: z.enum(['active', 'suspended']).optional(),
});

export const suspendSchema = z.object({ reason: z.string().trim().min(2).max(300) });

export interface SellerRow {
  id: string;
  name: string | null;
  phone: string;
  shopName: string | null;
  sellerType: string | null;
  status: 'active' | 'pending' | 'suspended';
  createdAt: string;
  orders: number;
  /** Orders in the last 30 days. */
  orders30: number;
  lastOrderAt: string | null;
  deal: SellerDeal | null;
}

/** Counts over a period, for a seller or a driver. */
export interface PeopleStats {
  orders: number;
  delivered: number;
  failed: number;
  returned: number;
  cancelled: number;
  /** Average recipient rating, 1–5; null with no ratings. */
  rating: number | null;
  ratings: number;
  /** Average seller rating of the driver, 1–5; null with none. */
  sellerRating: number | null;
  sellerRatings: number;
}

export interface RecentOrder {
  id: string;
  code: string;
  status: OrderStatus;
  createdAt: string;
  recipientName: string;
  /** Seller views: the delivery price; driver views: the driver's share. */
  amount: Dirhams;
  ratingStars: number | null;
}

export interface SellerDetail extends Omit<SellerRow, 'orders' | 'orders30' | 'lastOrderAt'> {
  pageUrl: string | null;
  suspendedReason: string | null;
  addresses: number;
  all: PeopleStats;
  last30: PeopleStats;
  /** Only for staff who handle money. */
  balance: { cash: Dirhams; bank: Dirhams } | null;
  recent: RecentOrder[];
  /** Asked from the app to have the account deleted. */
  deletionRequestedAt: string | null;
  /** Personal details erased. */
  deletedAt: string | null;
}

export interface DriverPerformance {
  online: boolean;
  lastSeenAt: string | null;
  currentOrder: { id: string; code: string; status: OrderStatus } | null;
  cashOwed: Dirhams;
  all: PeopleStats;
  last30: PeopleStats & {
    offers: number;
    accepted: number;
    /** Given back before pickup. */
    released: number;
    /** Orders with steps the phone saved with no signal and sent later. */
    sentLater: number;
    /** Steps saved with no signal that the server refused when they arrived. */
    refusedSteps: number;
    earnings: Dirhams;
  };
  recent: RecentOrder[];
}

export const auditQuerySchema = z.object({
  action: z.string().trim().max(60).optional(),
  actor: z.string().uuid().optional(),
  target: z.string().trim().max(80).optional(),
  /** The `next` of the page before: the last entry's id. */
  before: z.union([z.string().uuid(), z.string().datetime()]).optional(),
  limit: z.coerce.number().int().min(1).max(200).default(100),
});

export interface AuditEntry {
  id: string;
  at: string;
  action: string;
  actor: { id: string; name: string | null; phone: string; role: string } | null;
  targetId: string | null;
  /** What the target is, when it can be named: an order code or a person. */
  target: { kind: 'order' | 'user' | 'ticket'; label: string; href: string } | null;
  data: unknown;
}
