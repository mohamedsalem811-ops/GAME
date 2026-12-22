import type { L } from './text';

/** Who manages sellers, drivers and the audit log. */
export const MANAGE_ROLES = ['super_admin', 'admin'];

export const SELLER_TYPE_LABEL: Record<string, [string, string]> = {
  shop: ['محل', 'Shop'],
  individual: ['فرد', 'Individual'],
  social: ['صفحة تواصل', 'Social page'],
};

/** Every action the audit log records, in words. Unknown ones show as stored. */
const ACTIONS: Record<string, [string, string]> = {
  'signup.seller': ['سجّل تاجر جديد', 'Seller signed up'],
  'signup.driver': ['سجّل سائق جديد', 'Driver signed up'],
  'staff.upsert': ['أضاف موظفًا أو غيّر دوره', 'Added staff or changed a role'],
  'setup.mark': ['علّم بندًا في قائمة التجهيز', 'Marked a setup item'],
  'settings.pricing': ['غيّر إعدادات الرسوم', 'Changed fee settings'],
  'settings.office': ['غيّر عنوان المكتب', 'Changed the office'],
  'settings.features': ['غيّر مفاتيح الميزات الجديدة', 'Changed the new feature switches'],
  'settings.invites': ['غيّر مكافأة الدعوات', 'Changed the invite rewards'],
  'invite.enter': ['سجّل رمز دعوة لمنضم جديد', 'Recorded an invite code for a new person'],
  'invite.hold': ['أوقف مكافأة دعوة مؤقتًا', 'Held an invite reward'],
  'invite.release': ['سمح باستمرار مكافأة دعوة', 'Released an invite reward'],
  'invite.cancel': ['ألغى مكافأة دعوة', 'Cancelled an invite reward'],
  'address.create': ['أضاف عنوان استلام لمحل', 'Added a shop pickup address'],
  'address.update': ['عدّل عنوان استلام لمحل', 'Edited a shop pickup address'],
  'address.default': ['غيّر العنوان الافتراضي لمحل', 'Changed a shop’s default address'],
  'address.delete': ['حذف عنوان استلام لمحل', 'Deleted a shop pickup address'],
  'settings.login_sms': ['شغّل أو أوقف رسائل الدخول', 'Turned login SMS on or off'],
  'settings.finance': ['غيّر إعدادات المال', 'Changed money settings'],
  'settings.dispatch': ['غيّر إعدادات التوزيع', 'Changed dispatch settings'],
  'settings.contract': ['غيّر عقد السائق', 'Changed the driver contract'],
  'zones.load_draft': ['حمّل مسودة المناطق', 'Loaded the draft zones'],
  'zone.create': ['أضاف منطقة', 'Added a zone'],
  'zone.update': ['عدّل منطقة', 'Edited a zone'],
  'zone.delete': ['حذف منطقة', 'Deleted a zone'],
  'prices.update': ['عدّل الأسعار', 'Edited prices'],
  'prices.change': ['غيّر الأسعار دفعة واحدة', 'Changed prices in bulk'],
  'seller.deal': ['غيّر السعر الخاص لتاجر', "Changed a seller’s special price"],
  'seller.suspend': ['أوقف تاجرًا', 'Suspended a seller'],
  'seller.activate': ['أعاد تفعيل تاجر', 'Reactivated a seller'],
  'driver.join': ['أرسل طلب انضمام', 'Sent a join request'],
  'driver.update': ['عدّل بيانات سائق', "Edited a driver’s details"],
  'driver.document': ['أضاف وثيقة سائق', 'Added a driver document'],
  'driver.contract': ['وقّع السائق العقد', 'Driver signed the contract'],
  'driver.activate': ['فعّل سائقًا', 'Activated a driver'],
  'driver.reactivate': ['أعاد تفعيل سائق', 'Reactivated a driver'],
  'driver.suspend': ['أوقف سائقًا', 'Suspended a driver'],
  'driver.auto_pause': ['أوقفت القاعدة سائقًا مؤقتًا (إرجاع طلبات)', 'The give-back rule paused a driver'],
  'driver.unpause': ['رفع إيقاف سائق مؤقت', 'Lifted a driver’s pause'],
  'order.create': ['أنشأ طلبًا', 'Created an order'],
  'order.cancel': ['ألغى طلبًا', 'Cancelled an order'],
  'order.accept': ['قبل طلبًا', 'Accepted an order'],
  'order.release': ['أرجع طلبًا قبل الاستلام', 'Gave an order back'],
  'order.assign': ['أعطى طلبًا لسائق', 'Gave an order to a driver'],
  'order.unassign': ['سحب طلبًا من سائق', 'Took an order off a driver'],
  'order.rated': ['قيّم المستلم التوصيل', 'Recipient rated a delivery'],
  'money.settle': ['استلم نقودًا من سائق', 'Took cash from a driver'],
  'money.payout': ['دفع لتاجر', 'Paid a seller'],
  'money.deposit': ['أودع في المصرف', 'Banked cash'],
  'money.adjust': ['تسوية يدوية', 'Manual adjustment'],
  'money.transfer_confirm': ['أكّد وصول تحويل', 'Confirmed a transfer'],
  'money.transfer_refund': ['أرجع تحويلًا', 'Refunded a transfer'],
  'support.open': ['فتح طلب مساعدة لاتصال', 'Logged a support call'],
  'support.update': ['غيّر حالة طلب مساعدة', 'Updated a support request'],
  'support.claim': ['طلب تعويضًا', 'Claimed compensation'],
  'support.claim_approve': ['قبل طلب تعويض', 'Approved a claim'],
  'support.claim_reject': ['رفض طلب تعويض', 'Rejected a claim'],
};

export const auditLabel = (L: L, action: string) => (ACTIONS[action] ? L(...ACTIONS[action]) : action);

/** The filter list: groups by the part before the dot. */
export const AUDIT_GROUPS: { value: string; ar: string; en: string }[] = [
  { value: 'order.', ar: 'الطلبات', en: 'Orders' },
  { value: 'money.', ar: 'المال', en: 'Money' },
  { value: 'seller.', ar: 'التجار', en: 'Sellers' },
  { value: 'driver.', ar: 'السائقون', en: 'Drivers' },
  { value: 'settings.', ar: 'الإعدادات', en: 'Settings' },
  { value: 'prices.', ar: 'الأسعار', en: 'Prices' },
  { value: 'zone', ar: 'المناطق', en: 'Zones' },
  { value: 'staff.', ar: 'الموظفون', en: 'Staff' },
  { value: 'support.', ar: 'الدعم', en: 'Support' },
  { value: 'signup.', ar: 'التسجيل', en: 'Sign-ups' },
];
