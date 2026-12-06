import type { OrderStatus, ParcelSize, VehicleType } from '@wasly/shared';
import type { StatusTone } from '../ds';

type L = (ar: string, en: string) => string;

export function statusText(status: OrderStatus, L: L): { tone: StatusTone; short: string; long: string } {
  switch (status) {
    case 'awaiting_location':
      return { tone: 'waiting', short: L('بانتظار الموقع', 'Waiting for location'), long: L('ننتظر أن يحدد الزبون موقعه', 'Waiting for the customer to share their location') };
    case 'pending':
      return { tone: 'waiting', short: L('ينتظر سائقًا', 'Waiting for a driver'), long: L('الطلب جاهز وينتظر سائقًا', 'Ready and waiting for a driver') };
    case 'assigned':
      return { tone: 'moving', short: L('السائق قادم إليك', 'Driver on the way'), long: L('السائق في الطريق إليك', 'The driver is on the way to you') };
    case 'picked_up':
      return { tone: 'moving', short: L('في الطريق للزبون', 'On the way'), long: L('الطلب مع السائق في الطريق إلى الزبون', 'The driver is taking it to the customer') };
    case 'delivered':
      return { tone: 'done', short: L('تم التسليم', 'Delivered'), long: L('وصل الطلب إلى الزبون', 'Delivered to the customer') };
    case 'failed':
      return { tone: 'problem', short: L('تعذّر التسليم', 'Not delivered'), long: L('تعذّر الوصول إلى الزبون', 'Couldn’t reach the customer') };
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

export const vehicleIcon = (v: VehicleType) => (v === 'motorbike' ? 'scooter' : 'car') as 'scooter' | 'car';

export const zoneName = (z: { nameAr: string; nameEn: string } | null | undefined, lang: 'ar' | 'en') => (z ? (lang === 'ar' ? z.nameAr : z.nameEn) : '');
