import type { OrderStatus, Quote } from '@wasly/shared';
import type { L } from './text';

export interface AdminOrder {
  id: string;
  code: string;
  status: OrderStatus;
  createdAt: string;
  sellerId: string;
  seller?: { name: string | null; phone: string; shopName: string | null } | null;
  pickup: { lat: number; lng: number; zone: { nameAr: string; nameEn: string } | null; details: string | null };
  recipient: { name: string; phone: string };
  drop: { lat: number | null; lng: number | null; zone: { nameAr: string; nameEn: string } | null; landmark: string | null; area: string | null; details: string | null; locationShared: boolean };
  parcel: { size: string; pieces: number; weightKg: number; description: string | null };
  photos: { id: string; kind: string; url: string; width: number; height: number }[];
  vehicle: string;
  notes: string | null;
  paymentMethod: string;
  feePayer: string;
  goodsAmount: number;
  quote: Quote | null;
  cancelledAt: string | null;
  cancelReason: string | null;
  cancellationFee: number;
  driver: { id: string; name: string | null; phone: string; vehicleType: string | null; plate: string | null; vehicleModel: string | null } | null;
  assignedAt: string | null;
  noDriverAt: string | null;
}

export const STATUS: Record<OrderStatus, { tone: string; ar: string; en: string }> = {
  awaiting_location: { tone: 'waiting', ar: 'ينتظر موقع المستلم', en: 'Waiting for pin' },
  pending: { tone: 'waiting', ar: 'ينتظر سائقًا', en: 'Waiting for driver' },
  assigned: { tone: 'moving', ar: 'السائق في الطريق', en: 'Driver assigned' },
  picked_up: { tone: 'moving', ar: 'مع السائق', en: 'Picked up' },
  delivered: { tone: 'done', ar: 'سُلّم', en: 'Delivered' },
  failed: { tone: 'problem', ar: 'تعذّر التسليم', en: 'Delivery failed' },
  returned: { tone: 'info', ar: 'أُرجع للتاجر', en: 'Returned' },
  cancelled: { tone: 'info', ar: 'أُلغي', en: 'Cancelled' },
};

export const PAYMENT_LABEL = (L: L, p: string) =>
  ({ cash: L('نقدًا عند الاستلام', 'Cash on delivery'), transfer: L('تحويل مصرفي', 'Bank transfer'), prepaid: L('مدفوع مسبقًا', 'Already paid') })[p] ?? p;
export const SIZE_LABEL = (L: L, s: string) =>
  ({ envelope: L('ظرف', 'Envelope'), shoebox: L('علبة حذاء', 'Shoebox'), suitcase: L('حقيبة', 'Suitcase'), fridge: L('ثلاجة', 'Fridge'), pallet: L('منصّة', 'Pallet') })[s] ?? s;
