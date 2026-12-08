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
  contract: {
    ar: 'مراجعة عقد السائق قانونياً',
    en: 'Legal review of the driver contract',
    howAr: 'نص العقد الحالي مسودة كتبناها. اعرضه على محامٍ ليبي، ثم الصق النص المعتمد في الإعدادات (عقد السائق) واحفظه. بعدها علّم هذه الخطوة منتهية.',
    howEn: 'The current text is a draft we wrote. Have a Libyan lawyer review it, paste the approved text in Settings (Driver contract) and save. Then mark this step done.',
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
  push_firebase: {
    ar: 'إشعارات أندرويد (Firebase)',
    en: 'Android notifications (Firebase)',
    howAr:
      'أنشئ مشروعًا مجانيًا في Firebase وأضف تطبيقي أندرويد: ly.com.wasl.driver و ly.com.wasl.seller. في expo.dev لكل تطبيق: ارفع ملف google-services.json كمتغير ملف باسم GOOGLE_SERVICES_JSON، وارفع مفتاح حساب الخدمة في Credentials ← Android ← FCM V1. لا ترسل أيًّا منهما في المحادثة. بعدها أبني نسخة أندرويد جديدة. حتى ذلك الحين تفحص التطبيقات الطلبات كل بضع ثوانٍ.',
    howEn:
      'Create a free Firebase project and add two Android apps: ly.com.wasl.driver and ly.com.wasl.seller. On expo.dev, for each app: upload google-services.json as a file variable named GOOGLE_SERVICES_JSON, and upload the service account key under Credentials → Android → FCM V1. Never send either in the chat. Then I build new Android apps. Until then the apps check for news every few seconds.',
  },
};
