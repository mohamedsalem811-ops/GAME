import type { HandlingOption, OrderEventView, OrderStatus, Quote, WindowKind } from '@wasly/shared';
import { windowLabel } from '@wasly/shared';
import type { L } from './text';

export interface AdminOrder {
  id: string;
  handling?: HandlingOption[] | null;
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
  /** Whether the order needs the recipient's 4-digit code. */
  hasCode?: boolean;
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
  arrivedPickupAt: string | null;
  pickedUpAt: string | null;
  arrivedDropAt: string | null;
  deliveredAt: string | null;
  failedAt: string | null;
  failReason: string | null;
  returnedAt: string | null;
  deliveryCode: string | null;
  cashCollected: number | null;
  trackToken: string | null;
  rating: { stars: number; comment: string | null } | null;
  events?: OrderEventView[];
}

export const PHOTO_KIND_LABEL = (L: L, k: string) =>
  ({
    parcel: L('من التاجر', 'From the seller'),
    pickup: L('عند الاستلام', 'At pickup'),
    delivery: L('عند التسليم', 'At delivery'),
    attempt: L('محاولة تسليم', 'Delivery attempt'),
    return: L('عند الإرجاع', 'At return'),
  })[k] ?? k;

export const FAIL_REASON_LABEL = (L: L, r: string) =>
  ({
    no_answer: L('المستلم لا يرد', 'Recipient didn’t answer'),
    wrong_address: L('عنوان خطأ', 'Wrong address'),
    refused: L('رفض الاستلام', 'Refused'),
    unsafe: L('مكان غير آمن', 'Unsafe place'),
    other: L('سبب آخر', 'Other'),
  })[r] ?? r;

const RELEASE_REASON_LABEL = (L: L, r: string) =>
  ({
    vehicle_problem: L('عطل في المركبة', 'Vehicle problem'),
    too_far: L('بعيد', 'Too far'),
    seller_not_ready: L('التاجر غير جاهز', 'Seller not ready'),
    bad_packaging: L('التغليف غير كافٍ', 'Packaging not good enough'),
    emergency: L('ظرف طارئ', 'Emergency'),
    other: L('سبب آخر', 'Other'),
  })[r] ?? r;

/** A driver step by its path in the app, for staff. */
export const STEP_LABEL = (L: L, step: string) =>
  ({
    arrived: L('الوصول', 'Arrived'),
    'picked-up': L('الاستلام', 'Picked up'),
    delivered: L('التسليم', 'Delivered'),
    failed: L('تعذّر التسليم', 'Not delivered'),
    returned: L('الإرجاع للتاجر', 'Returned'),
  })[step] ?? step;

/** One line of an order's timeline, for staff; a step the phone saved with no signal says so. */
export function EVENT_LABEL(L: L, e: OrderEventView): string {
  const d = (e.data ?? {}) as { savedOffline?: boolean; offlineTime?: string };
  if (!d.savedOffline) return eventText(L, e);
  return (
    eventText(L, e) +
    (d.offlineTime === 'server'
      ? L(' · أُرسل لاحقًا (حُسب بوقت وصوله: الهاتف كان متصلًا)', ' · sent later (timed when it arrived: the phone was in touch)')
      : L(' · أُرسل لاحقًا (حُفظ على الهاتف بلا إشارة)', ' · sent later (saved on the phone with no signal)'))
  );
}

function eventText(L: L, e: OrderEventView): string {
  const d = (e.data ?? {}) as { to?: string; reason?: string; note?: string | null; cash?: number; fee?: number; by?: string; driverName?: string | null; fields?: string[] };
  const who = e.by ?? '';
  const office = d.by === 'office' ? L(` · المكتب: ${who}`, ` · office: ${who}`) : '';
  const why = d.note ? ` — ${d.note}` : '';
  switch (e.type) {
    case 'created': return L(`أنشأه التاجر ${who}`, `Created by the seller ${who}`);
    case 'located': return (e.data as { unconfirmed?: boolean } | null)?.unconfirmed ? L('أُرسل للسائقين دون تأكيد المستلم (انتهت مدة الانتظار)', 'Sent to drivers without the recipient’s confirmation (the wait ran out)') : (e.data as { confirmed?: boolean } | null)?.confirmed ? L('أكّد المستلم أنه جاهز (بدون دبوس)', 'The recipient confirmed they are ready (no pin)') : L('حدد المستلم موقعه', 'The recipient dropped a pin');
    case 'assigned':
      if (d.by === 'office') return L(`أعطاه ${e.by ?? 'المكتب'} للسائق ${d.driverName ?? ''}`, `${e.by ?? 'The office'} gave it to ${d.driverName ?? 'a driver'}`);
      return L(`قبله ${who}`, `Accepted by ${who}`);
    case 'released':
      if (d.by === 'office') return L(`سحبه ${e.by ?? 'المكتب'} من السائق ${d.driverName ?? ''}`, `${e.by ?? 'The office'} took it off ${d.driverName ?? 'the driver'}`);
      return L(`أرجعه ${who}: ${RELEASE_REASON_LABEL(L, d.reason ?? '')}`, `Given back by ${who}: ${RELEASE_REASON_LABEL(L, d.reason ?? '')}`);
    case 'arrived_pickup': return L('وصل السائق للاستلام', 'Driver at pickup');
    case 'picked_up': return L('استلم السائق الطرد', 'Picked up');
    case 'arrived_drop': return L('وصل السائق للمستلم', 'Driver at drop-off');
    case 'call': return d.to === 'seller' ? L('اتصل السائق بالتاجر', 'Driver called the seller') : L('اتصل السائق بالمستلم', 'Driver called the recipient');
    case 'delivered': return L('سُلّم', 'Delivered') + office + (d.by === 'office' ? why : '');
    case 'failed': return L(`تعذّر التسليم: ${FAIL_REASON_LABEL(L, d.reason ?? '')}`, `Not delivered: ${FAIL_REASON_LABEL(L, d.reason ?? '')}`) + why + office;
    case 'returned': return L('أُرجع للتاجر', 'Returned to the seller') + office + (d.by === 'office' ? why : '');
    case 'cancelled':
      if (d.reason === 'pin_expired') return L('أُلغي تلقائيًا: لم يرسل المستلم موقعه', 'Cancelled automatically: the recipient never sent a pin');
      return L('أُلغي', 'Cancelled') + office + (d.by === 'office' && d.reason ? ` — ${d.reason}` : '') + (d.fee ? L(` · رسوم ${d.fee / 1000} د.ل`, ` · fee LYD ${d.fee / 1000}`) : '');
    case 'edited': return L(`عدّل المكتب التفاصيل (${who})`, `Details changed by the office (${who})`) + (d.reason ? ` — ${d.reason}` : '');
    case 'code_reset': return L(`رمز استلام جديد (${who})`, `New delivery code (${who})`);
    case 'return_confirmed': return L('أكّد التاجر وصول الطرد الراجع', 'The seller confirmed the parcel came back');
    case 'pin_reminder': return L('أرسلنا للمستلم تذكيرًا بتحديد موقعه', 'Texted the recipient a reminder to send their pin');
    case 'return_disputed': return L('قال التاجر إن الطرد لم يرجع', 'The seller says the parcel did not come back');
    case 'held': {
      const until = (e.data as { until?: string } | null)?.until;
      const at = until ? new Date(until).toLocaleString('en-GB', { timeZone: 'Africa/Tripoli', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }) : '';
      return L(`المحل مقفل: مجدول حتى ${at}`, `Shop closed: scheduled until ${at}`);
    }
    case 'try_started': return L('بدأ الزبون القياس عند الباب', 'The customer started trying it on');
    case 'try_outcome': {
      const t = (e.data ?? {}) as { outcome?: string; collected?: number; piecesBack?: number };
      if (t.outcome === 'kept_all') return L('القياس: أخذ كل شيء', 'Try-on: kept everything');
      if (t.outcome === 'kept_none') return L('القياس: لم يأخذ شيئًا', 'Try-on: kept nothing');
      return L(`القياس: أخذ جزءًا ودفع ${(t.collected ?? 0) / 1000} د.ل، ${t.piecesBack ?? 1} قطع راجعة`, `Try-on: kept part, paid LYD ${(t.collected ?? 0) / 1000}, ${t.piecesBack ?? 1} piece(s) back`);
    }
    case 'kept_some_answer': return (e.data as { accept?: boolean } | null)?.accept ? L('وافق التاجر على المبلغ', 'The seller accepted the amount') : L('اعترض التاجر على المبلغ (تذكرة)', 'The seller disputed the amount (ticket)');
    case 'released_hold': return L('حان وقته: أُرسل للسائقين', 'Its time came: sent to drivers');
    case 'window': {
      const w = (e.data ?? {}) as { kind?: WindowKind; start?: string; end?: string; by?: string };
      if (!w.kind || !w.start || !w.end) return L('موعد التسليم: الآن', 'Delivery time: now');
      const who = w.by === 'shop' ? L('التاجر', 'The seller') : L('الزبون', 'The customer');
      return L(`${who} اختار موعد التسليم: ${windowLabel({ kind: w.kind, start: w.start, end: w.end }, 'ar')}`, `${who} chose the delivery time: ${windowLabel({ kind: w.kind, start: w.start, end: w.end }, 'en')}`);
    }
    case 'step_refused': {
      const r = (e.data ?? {}) as { step?: string; code?: string };
      return L(`رُفضت خطوة حفظها هاتف السائق بلا إشارة: ${STEP_LABEL(L, r.step ?? '')} (${r.code ?? ''})`, `A step the driver's phone saved with no signal was refused: ${STEP_LABEL(L, r.step ?? '')} (${r.code ?? ''})`);
    }
  }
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
