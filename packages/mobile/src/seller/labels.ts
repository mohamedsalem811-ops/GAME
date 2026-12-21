import type { FailReason, OrderEventView, OrderStatus, ParcelSize, VehicleType, WindowKind } from '@wasly/shared';
import { toLyd, windowLabel } from '@wasly/shared';
import type { StatusTone } from '../ds';

type L = (ar: string, en: string) => string;

export function statusText(status: OrderStatus, L: L): { tone: StatusTone; short: string; long: string } {
  switch (status) {
    case 'awaiting_location':
      return { tone: 'waiting', short: L('بانتظار الموقع', 'Waiting for location'), long: L('ننتظر أن يحدد الزبون موقعه أو يؤكد أنه جاهز', 'Waiting for the customer to share their location or confirm they are ready') };
    case 'pending':
      return { tone: 'waiting', short: L('ينتظر سائقًا', 'Waiting for a driver'), long: L('الطلب جاهز وينتظر سائقًا', 'Ready and waiting for a driver') };
    case 'assigned':
      return { tone: 'moving', short: L('السائق قادم إليك', 'Driver on the way'), long: L('السائق في الطريق إليك', 'The driver is on the way to you') };
    case 'picked_up':
      return { tone: 'moving', short: L('في الطريق للزبون', 'On the way'), long: L('الطلب مع السائق في الطريق إلى الزبون', 'The driver is taking it to the customer') };
    case 'delivered':
      return { tone: 'done', short: L('تم التسليم', 'Delivered'), long: L('وصل الطلب إلى الزبون', 'Delivered to the customer') };
    case 'failed':
      return { tone: 'problem', short: L('تعذّر التسليم', 'Not delivered'), long: L('تعذّر التسليم، والسائق يرجع الطرد إليك', 'Not delivered: the driver is bringing it back to you') };
    case 'returned':
      return { tone: 'info', short: L('رجع إليك', 'Returned'), long: L('رجع الطلب إليك', 'The order came back to you') };
    case 'cancelled':
      return { tone: 'info', short: L('أُلغي', 'Cancelled'), long: L('ألغيت هذا الطلب', 'You cancelled this order') };
  }
}

export const sizeLabel = (s: ParcelSize, L: L) =>
  ({ envelope: L('ظرف', 'Envelope'), shoebox: L('علبة', 'Box'), suitcase: L('حقيبة', 'Bag'), fridge: L('كبير', 'Large'), pallet: L('بضاعة', 'Stock') })[s];

export const vehicleLabel = (v: VehicleType, L: L) =>
  ({ motorbike: L('دراجة', 'Motorbike'), car: L('سيارة', 'Car'), van: L('فان', 'Van'), truck: L('شاحنة', 'Truck') })[v];

export const vehicleIcon = (v: VehicleType) => ({ motorbike: 'scooter', car: 'car', van: 'van', truck: 'truck' } as const)[v];

export const zoneName = (z: { nameAr: string; nameEn: string } | null | undefined, lang: 'ar' | 'en') => (z ? (lang === 'ar' ? z.nameAr : z.nameEn) : '');

export const failReasonText = (r: FailReason, L: L) =>
  ({
    no_answer: L('الزبون لم يرد', 'The customer didn’t answer'),
    wrong_address: L('العنوان خطأ', 'Wrong address'),
    refused: L('الزبون رفض الاستلام', 'The customer refused it'),
    unsafe: L('المكان غير آمن', 'The place wasn’t safe'),
    other: L('سبب آخر', 'Another reason'),
  })[r];

/** One line of the order's timeline. */
export function eventText(e: OrderEventView, L: L): string {
  const d = (e.data ?? {}) as { to?: string; reason?: string; by?: string; confirmed?: boolean; unconfirmed?: boolean };
  switch (e.type) {
    case 'created':
      return L('أنشأت الطلب', 'You created the order');
    case 'held':
      return L('المحل مقفل: نرسله وقت الفتح', 'The shop is closed: it goes out when you open');
    case 'try_started':
      return L('بدأ الزبون القياس عند الباب', 'The customer started trying it on');
    case 'try_outcome': {
      const t = (e.data ?? {}) as { outcome?: string; collected?: number; piecesBack?: number };
      if (t.outcome === 'kept_all') return L('أخذ الزبون كل شيء', 'The customer kept everything');
      if (t.outcome === 'kept_none') return L('لم يأخذ الزبون شيئًا: الطرد راجع لك', 'The customer kept nothing: it is coming back to you');
      return L(
        `أخذ الزبون جزءًا ودفع ${toLyd(t.collected ?? 0)} د.ل · ${t.piecesBack ?? 1} قطع راجعة لك`,
        `The customer kept part and paid LYD ${toLyd(t.collected ?? 0)} · ${t.piecesBack ?? 1} piece(s) coming back`,
      );
    }
    case 'kept_some_answer':
      return (e.data as { accept?: boolean } | null)?.accept ? L('وافقت على المبلغ', 'You accepted the amount') : L('قلت إن المبلغ غير صحيح: فتحنا تذكرة', 'You said the amount was wrong: a ticket is open');
    case 'released_hold':
      return L('حان وقته: نبحث عن سائق', 'Its time came: finding a driver');
    case 'window': {
      const w = (e.data ?? {}) as { kind?: WindowKind; start?: string; end?: string; by?: string };
      if (!w.kind || !w.start || !w.end) return L('الزبون يبيه الآن', 'The customer wants it now');
      const label = windowLabel({ kind: w.kind, start: w.start, end: w.end }, L('ar', 'en') as 'ar' | 'en');
      return w.by === 'shop' ? L(`حدّدت موعد التسليم: ${label}`, `You set the delivery time: ${label}`) : L(`الزبون اختار موعد التسليم: ${label}`, `The customer chose the delivery time: ${label}`);
    }
    case 'located':
      if (d.unconfirmed) return L('لم يؤكد الزبون، فأرسلناه للسائقين على المنطقة', 'The customer didn’t confirm, so we sent it to drivers for the area');
      return d.confirmed ? L('أكّد الزبون أنه جاهز', 'The customer confirmed they are ready') : L('حدد الزبون موقعه', 'The customer dropped their pin');
    case 'assigned':
      return L(`قبله ${e.by ?? 'سائق'}`, `${e.by ?? 'A driver'} accepted`);
    case 'released':
      return L('أرجعه السائق، نبحث عن سائق آخر', 'The driver gave it back; finding another');
    case 'arrived_pickup':
      return L('وصل السائق إليك', 'The driver reached you');
    case 'picked_up':
      return L('استلم السائق الطرد', 'The driver picked it up');
    case 'arrived_drop':
      return L('وصل السائق إلى الزبون', 'The driver reached the customer');
    case 'call':
      return d.to === 'seller' ? L('اتصل السائق بك', 'The driver called you') : L('اتصل السائق بالزبون', 'The driver called the customer');
    case 'delivered':
      return L('سُلّم الطلب', 'Delivered');
    case 'failed':
      return L(`تعذّر التسليم: ${failReasonText(d.reason as FailReason, L) ?? ''}`, `Not delivered: ${failReasonText(d.reason as FailReason, L) ?? ''}`);
    case 'returned':
      return L('رجع الطرد إليك', 'The parcel came back to you');
    case 'cancelled':
      if (d.reason === 'pin_expired') return L('أُلغي: لم يرسل الزبون موقعه', 'Cancelled: the customer never sent their pin');
      return d.by === 'office' ? L('ألغاه مكتب وصّلي', 'Wasly’s office cancelled it') : L('أُلغي الطلب', 'The order was cancelled');
    case 'edited':
      return L('عدّل مكتب وصّلي التفاصيل', 'Wasly’s office changed the details');
    case 'code_reset':
      return L('رمز استلام جديد: أرسله للزبون', 'New delivery code: send it to the customer');
    case 'return_confirmed':
      return L('أكّدت أن الطرد رجع إليك', 'You confirmed the parcel came back');
    case 'pin_reminder':
      return L('ذكّرنا الزبون برسالة ليحدد موقعه', 'We texted the customer a reminder to send their pin');
    case 'return_disputed':
      return L('قلت إن الطرد لم يرجع: فتحنا طلب دعم', 'You said it did not come back: we opened a support request');
    case 'step_refused':
      return L('خطوة أرسلها هاتف السائق متأخرًا لم تُقبل: يتابعها مكتب وصّلي', 'A step the driver’s phone sent late was not accepted: Wasly’s office is on it');
  }
}
