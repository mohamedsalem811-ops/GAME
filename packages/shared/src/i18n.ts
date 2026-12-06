export const LANGUAGES = ['ar', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];
export const DEFAULT_LANGUAGE: Language = 'ar';

export function isRtl(lang: Language): boolean {
  return lang === 'ar';
}

const ar = {
  'app.seller': 'وصّلي',
  'app.driver': 'وصّلي للسائقين',
  'app.admin': 'لوحة تحكم وصّلي',
  'app.tagline': 'من مجموعة سالفورد ليبيا',
  'auth.phone.title': 'سجّل دخولك برقم هاتفك',
  'auth.phone.label': 'رقم الهاتف',
  'auth.phone.placeholder': '091 234 5678',
  'auth.phone.submit': 'أرسل الرمز',
  'auth.code.title': 'أدخل الرمز',
  'auth.code.sentTo': 'أرسلنا رمزًا من 6 أرقام إلى {phone}',
  'auth.code.label': 'رمز التحقق',
  'auth.code.submit': 'دخول',
  'auth.code.resend': 'إعادة إرسال الرمز',
  'auth.code.change': 'تغيير الرقم',
  'auth.logout': 'تسجيل الخروج',
  'home.welcome': 'أهلًا بك في وصّلي',
  'home.loggedInAs': 'تم تسجيل دخولك برقم {phone}',
  'home.role': 'نوع الحساب: {role}',
  'home.comingSoon': 'الطلبيات قادمة في الخطوة 2.',
  'driver.pending': 'حسابك بانتظار التسجيل في المكتب. زر مكتب وصّلي مع هويتك ورخصة القيادة ومستندات المركبة.',
  'nav.overview': 'الرئيسية',
  'nav.staff': 'الموظفون',
  'nav.smsLog': 'رسائل الاختبار',
  'dash.overview.title': 'لوحة التحكم',
  'dash.overview.body': 'هذه نسخة الخطوة 1: تسجيل الدخول وأدوار الموظفين. الطلبيات والخريطة والفلوس تأتي في الخطوات القادمة.',
  'staff.title': 'الموظفون',
  'staff.add': 'إضافة موظف أو تغيير دوره',
  'staff.phone': 'رقم الهاتف',
  'staff.name': 'الاسم',
  'staff.role': 'الدور',
  'staff.save': 'حفظ',
  'staff.saved': 'تم الحفظ.',
  'staff.onlySuperAdmin': 'المدير العام وحده يضيف الموظفين ويغيّر أدوارهم.',
  'sms.title': 'رسائل الاختبار',
  'sms.note': 'على خادم الاختبار لا تُرسل رسائل SMS حقيقية بعد. رموز الدخول تظهر هنا للمدير العام فقط.',
  'sms.empty': 'لا توجد رسائل بعد.',
  'sms.time': 'الوقت',
  'sms.message': 'الرسالة',
  'lang.switch': 'English',
  'role.seller': 'تاجر',
  'role.driver': 'سائق',
  'role.super_admin': 'مدير عام',
  'role.admin': 'مدير',
  'role.dispatcher': 'موزّع طلبات',
  'role.finance': 'مالية',
  'role.support': 'دعم',
  'error.invalid_phone': 'رقم الهاتف غير صحيح. اكتب رقمًا ليبيًا مثل 0912345678.',
  'error.invalid_code': 'الرمز غير صحيح.',
  'error.code_expired': 'انتهت صلاحية الرمز. اطلب رمزًا جديدًا.',
  'error.too_many_attempts': 'محاولات كثيرة. اطلب رمزًا جديدًا.',
  'error.too_many_requests': 'طلبات كثيرة. انتظر قليلًا ثم حاول مجددًا.',
  'error.sms_failed': 'تعذر إرسال الرسالة. حاول مجددًا بعد قليل.',
  'error.not_allowed_in_app': 'هذا الحساب لا يستطيع الدخول من هذا التطبيق.',
  'error.account_suspended': 'هذا الحساب موقوف. تواصل مع الدعم.',
  'error.unauthorized': 'انتهت الجلسة. سجّل دخولك مجددًا.',
  'error.network': 'تعذر الاتصال بالخادم. تأكد من الإنترنت وحاول مجددًا.',
  'error.unknown': 'حدث خطأ غير متوقع.',
} as const;

export type MessageKey = keyof typeof ar;

const en: Record<MessageKey, string> = {
  'app.seller': 'Wasly',
  'app.driver': 'Wasly Driver',
  'app.admin': 'Wasly Admin',
  'app.tagline': 'by Salford Libya Group',
  'auth.phone.title': 'Log in with your phone number',
  'auth.phone.label': 'Phone number',
  'auth.phone.placeholder': '091 234 5678',
  'auth.phone.submit': 'Send code',
  'auth.code.title': 'Enter the code',
  'auth.code.sentTo': 'We sent a 6-digit code to {phone}',
  'auth.code.label': 'Verification code',
  'auth.code.submit': 'Log in',
  'auth.code.resend': 'Resend code',
  'auth.code.change': 'Change number',
  'auth.logout': 'Log out',
  'home.welcome': 'Welcome to Wasly',
  'home.loggedInAs': 'Logged in as {phone}',
  'home.role': 'Account type: {role}',
  'home.comingSoon': 'Orders arrive in step 2.',
  'driver.pending': 'Your account is waiting for registration at the office. Visit the Wasly office with your ID, driving licence and vehicle documents.',
  'nav.overview': 'Overview',
  'nav.staff': 'Staff',
  'nav.smsLog': 'Test SMS',
  'dash.overview.title': 'Dashboard',
  'dash.overview.body': 'This is the step 1 version: login and staff roles. Orders, the map and money come in the next steps.',
  'staff.title': 'Staff',
  'staff.add': 'Add a staff member or change their role',
  'staff.phone': 'Phone number',
  'staff.name': 'Name',
  'staff.role': 'Role',
  'staff.save': 'Save',
  'staff.saved': 'Saved.',
  'staff.onlySuperAdmin': 'Only the super admin adds staff and changes roles.',
  'sms.title': 'Test SMS',
  'sms.note': 'The test server does not send real SMS yet. Login codes appear here, for the super admin only.',
  'sms.empty': 'No messages yet.',
  'sms.time': 'Time',
  'sms.message': 'Message',
  'lang.switch': 'العربية',
  'role.seller': 'Seller',
  'role.driver': 'Driver',
  'role.super_admin': 'Super admin',
  'role.admin': 'Admin',
  'role.dispatcher': 'Dispatcher',
  'role.finance': 'Finance',
  'role.support': 'Support',
  'error.invalid_phone': 'Invalid phone number. Enter a Libyan number like 0912345678.',
  'error.invalid_code': 'Wrong code.',
  'error.code_expired': 'The code expired. Request a new one.',
  'error.too_many_attempts': 'Too many attempts. Request a new code.',
  'error.too_many_requests': 'Too many requests. Wait a moment and try again.',
  'error.sms_failed': 'Could not send the SMS. Try again shortly.',
  'error.not_allowed_in_app': 'This account cannot log in to this app.',
  'error.account_suspended': 'This account is suspended. Contact support.',
  'error.unauthorized': 'Your session ended. Log in again.',
  'error.network': 'Could not reach the server. Check your connection and try again.',
  'error.unknown': 'Something went wrong.',
};

const dictionaries: Record<Language, Record<MessageKey, string>> = { ar, en };

export function translate(
  lang: Language,
  key: MessageKey,
  params?: Record<string, string>,
): string {
  let text = dictionaries[lang][key] ?? dictionaries.ar[key] ?? key;
  if (params) {
    for (const [name, value] of Object.entries(params)) text = text.replace(`{${name}}`, value);
  }
  return text;
}

export function errorMessage(lang: Language, code: string | undefined): string {
  const key = `error.${code ?? 'unknown'}` as MessageKey;
  return key in ar ? translate(lang, key) : translate(lang, 'error.unknown');
}
