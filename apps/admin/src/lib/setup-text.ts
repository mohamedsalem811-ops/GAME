import type { SetupItem } from '@wasly/shared';

/** What each setup item asks of the super admin, and where to do it. */
export const SETUP_TEXT: Record<SetupItem, { ar: string; en: string; howAr: string; howEn: string; href?: string }> = {
  office: {
    ar: 'عنوان مكتب تسجيل السائقين',
    en: 'Driver registration office',
    howAr: 'اكتب العنوان وأوقات الدوام والهاتف ورابط الخريطة. يراها السائقون الجدد في التطبيق.',
    howEn: 'Enter the address, opening hours, phone and map link. New drivers see them in the app.',
    href: '/settings',
  },
  zones_prices: {
    ar: 'اعتماد مناطق طرابلس والأسعار',
    en: 'Approve the Tripoli zones and prices',
    howAr: 'راجع مسودة المناطق وسعر كل رحلة لكل مركبة، وعدّل ما يلزم، ثم علّمها كمنجزة.',
    howEn: 'Review the draft zones and the price of each trip for each vehicle, change what is needed, then mark it done.',
    href: '/pricing',
  },
  fees: {
    ar: 'اعتماد الرسوم والحدود',
    en: 'Approve fees and limits',
    howAr: 'حصة السائق، ورسوم الدفع عند الاستلام والإرجاع والإلغاء والانتظار، وأقصى مبلغ نقدي.',
    howEn: "The driver's share, the cash-on-delivery, return, cancellation and waiting fees, and the cash limit.",
    href: '/settings',
  },
  login_sms: {
    ar: 'تشغيل رسائل رمز الدخول قبل التجربة',
    en: 'Turn login SMS back on before the pilot',
    howAr: 'أُطفئت أثناء البناء لتوفير الرصيد. شغّلها قبل أن يبدأ التجار والسائقون الحقيقيون.',
    howEn: 'Turned off while building to save credit. Turn it on before real sellers and drivers start.',
    href: '/sms-log',
  },
  google_maps: {
    ar: 'مفتاح خرائط Google',
    en: 'Google Maps key',
    howAr: 'لدبابيس الخريطة داخل التطبيق. أرسله إلى Claude عبر النموذج الآمن، لا في المحادثة. يُعلَّم تلقائيًا حين يُضاف على الخادم.',
    howEn: 'For map pins inside the app. Send it to Claude through the secure form, not in the chat. Marked done automatically once it is on the server.',
  },
  track_dns: {
    ar: 'سجل DNS لصفحة الزبون',
    en: "DNS record for the customer's page",
    howAr: 'أضف سجل track-test.wasl.com.ly يشير إلى خادم الاختبار، ثم علّمه كمنجز.',
    howEn: 'Add a record for track-test.wasl.com.ly pointing at the test server, then mark it done.',
  },
};
