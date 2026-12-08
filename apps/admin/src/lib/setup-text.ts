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
    ar: 'اعتماد الرسوم',
    en: 'Approve the fees',
    howAr: 'حصة السائق، ورسوم الدفع عند الاستلام والإرجاع والإلغاء والانتظار، وأقصى مبلغ نقدي للطلب الواحد. في الإعدادات ← الأسعار.',
    howEn: "The driver's share, the cash-on-delivery, return, cancellation and waiting fees, and the most cash per order. In Settings → prices.",
    href: '/settings',
  },
  cash_point: {
    ar: 'مكتب تسليم النقد',
    en: 'Cash point office',
    howAr: 'العنوان وأوقات العمل للمكان الذي يسلّم فيه السائقون النقد. يظهر في شاشة «المال» عند السائق. في الإعدادات ← المال والدفعات.',
    howEn: "The address and hours where drivers hand in cash. Shown on the driver's Money screen. In Settings → Money and payouts.",
    href: '/settings',
  },
  bank_account: {
    ar: 'حساب وصّلي المصرفي للتحويلات',
    en: "Wasly's bank account for transfers",
    howAr: 'المصرف واسم الحساب ورقمه أو IBAN. يظهر للمستلمين الذين يدفعون بالتحويل. في الإعدادات ← المال والدفعات.',
    howEn: 'Bank, account name, and number or IBAN. Shown to recipients who pay by transfer. In Settings → Money and payouts.',
    href: '/settings',
  },
  money_rules: {
    ar: 'اعتماد قواعد النقد والدفع للتجار',
    en: 'Approve cash and payout rules',
    howAr: 'أقصى نقد مع السائق، ومهلة تسليمه، وأيام الدفع للتجار، وأقل مبلغ للدفع، وهل ينتظر التسليم تأكيد التحويل، وهل تُحسب رسوم الانتظار.',
    howEn: 'Most cash a driver holds, the time to hand it in, seller payout days, the smallest payout, whether handover waits for transfers, and whether waiting is charged.',
    href: '/settings',
  },
  dispatch_rules: {
    ar: 'اعتماد قواعد توزيع الطلبات',
    en: 'Approve the dispatch rules',
    howAr: 'وقت قبول العرض، وعدد السائقين ونطاق البحث، وقواعد التسليم الفاشل، ورمز الاستلام، وصورة التسليم، ورسالة التتبع. في الإعدادات ← توزيع الطلبات.',
    howEn: 'Time to accept, drivers per round and search radius, failed-delivery rules, the delivery code, the delivery photo and the tracking SMS. In Settings → Sending orders to drivers.',
    href: '/settings',
  },
  staff: {
    ar: 'إضافة موظفي التجربة',
    en: 'Add the pilot staff',
    howAr: 'أضف من سيعمل في الموزّعين والدعم والمالية (خزينة النقد) بأرقام هواتفهم وأدوارهم.',
    howEn: 'Add the people who will dispatch, do support and run finance (the cash desk), with their phone numbers and roles.',
    href: '/staff',
  },
  street_test: {
    ar: 'تجربة في الشارع على بيانات الجوال',
    en: 'Street test on mobile data',
    howAr: 'توصيلات حقيقية في مناطق مختلفة من طرابلس: التتبع المباشر والمحادثة والرسائل الصوتية والإشعارات تصل خلال ثوانٍ.',
    howEn: 'Real deliveries in different parts of Tripoli: live tracking, chat, voice notes and notifications arrive within seconds.',
  },
  money_test_day: {
    ar: 'يوم اختبار للفلوس',
    en: 'A money test day',
    howAr: 'طلبات نقدية وبالتحويل، واستلام النقد في الخزينة، والدفع للتاجر. يجب أن تبقى صفحة «المال» تقول «الحسابات متوازنة».',
    howEn: 'Cash and transfer orders, taking cash at the desk and paying the seller. The Money page must still say "Books balance".',
    href: '/money',
  },
  login_sms: {
    ar: 'رسائل رمز الدخول (رسالة)',
    en: 'Login SMS (Resala)',
    howAr: 'اشحن رصيد «رسالة»، واصنع مفتاحًا جديدًا بدل القديم وأعطه لـClaude عبر النموذج الآمن فقط (لا في المحادثة)، ثم شغّل الرسائل وعلّم هذا البند منجزًا.',
    howEn: 'Top up the Resala credit, make a new key to replace the old one and give it to Claude only through the secure form (never in the chat), then turn the messages on and mark this done.',
    href: '/sms-log',
  },
  privacy_terms: {
    ar: 'سياسة الخصوصية وشروط الاستخدام',
    en: 'Privacy policy and terms of use',
    howAr: 'يطلبها متجر Google Play وApple. يكتب Claude المسودة؛ يراجعها محامٍ، ثم تُنشر على موقع وصّلي.',
    howEn: 'Google Play and Apple require them. Claude drafts them; a lawyer reviews them; then they go on the Wasly website.',
  },
  name_legal: {
    ar: 'الاسم والسجل التجاري',
    en: 'Name and commercial registration',
    howAr: 'تحقق من اسم «وصّلي» كعلامة تجارية في ليبيا، واسأل السجل التجاري إن كان التوصيل يحتاج نشاطًا خاصًا في سجل سالفورد ليبيا تك.',
    howEn: 'Check "Wasly" as a trademark in Libya, and ask the commercial registry whether delivery needs its own activity in Salford Libya Tech\'s registration.',
  },
  app_stores: {
    ar: 'حسابات متاجر التطبيقات',
    en: 'App store accounts',
    howAr: 'حساب مطوّر Google Play (25 دولارًا مرة واحدة) وحساب Apple Developer (99 دولارًا سنويًا) باسم الشركة. بعدها يجهّز Claude صفحات المتجر ويرفع التطبيقين.',
    howEn: 'A Google Play developer account ($25 once) and an Apple Developer account ($99 a year) in the company name. Then Claude prepares the store pages and uploads both apps.',
  },
  production_server: {
    ar: 'خادم الإطلاق الرسمي',
    en: 'Launch server',
    howAr: 'خادم للتشغيل الحقيقي منفصل عن خادم الاختبار، وسجلات DNS لعناوينه (api وadmin وtrack على wasl.com.ly). يجهّزه Claude بعد أن تشتريه، ونسخ احتياطية يومية.',
    howEn: 'A live server separate from the test one, and DNS records for its addresses (api, admin and track on wasl.com.ly). Claude sets it up, with daily backups, once you buy it.',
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
