'use client';

import { useEffect, useState } from 'react';
import { errorMessage, FEATURES, type FeatureKey, type FeatureMode, type FeatureNumbers, type FeatureSettings, Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

type Person = { id: string; name: string | null; phone: string; role: string };
type View = FeatureSettings & { people: Person[] };

const NAMES: Record<FeatureKey, { ar: string; en: string; hintAr: string; hintEn: string }> = {
  shopAddresses: { ar: 'عناوين المحل', en: 'Shop addresses', hintAr: 'حتى ثلاثة عناوين استلام محفوظة على الخريطة، بملاحظة وساعات وصورة واجهة.', hintEn: 'Up to three saved pickup places on the map, with a note, hours and a storefront photo.' },
  driverNotes: { ar: 'ملاحظات للسائق', en: 'Notes to the driver', hintAr: 'أزرار سريعة ونص وملاحظة صوتية على كل طلب.', hintEn: 'Quick chips, text and a voice note on each order.' },
  handling: { ar: 'خيارات التعامل', en: 'Handling options', hintAr: 'ممنوع الفتح، يسمح بالمعاينة، ممنوع القياس، قابل للكسر وغيرها.', hintEn: 'No opening, may inspect, no trying on, fragile and the rest.' },
  tryAtDoor: { ar: 'القياس عند الباب', en: 'Try at the door', hintAr: 'السائق ينتظر 5 أو 10 دقائق برسوم، ونتيجة من ثلاث.', hintEn: 'The driver waits 5 or 10 minutes for a fee, with three outcomes.' },
  shopHours: { ar: 'ساعات عمل المحل', en: 'Shop opening hours', hintAr: 'الطلب وقت الإغلاق ينتظر وقت الفتح.', hintEn: 'An order made while closed waits for the opening time.' },
  bankPayouts: { ar: 'الرصيد والتحويل للمصرف', en: 'Balance and bank payouts', hintAr: 'الرصيد بأجزائه وكشف الحساب والتحويل لحساب مصرفي. الكاش من المكتب يبقى شغال.', hintEn: 'The balance with its parts, the statement and payouts to a bank account. Cash at the office keeps working.' },
  autoPayouts: { ar: 'التحويل الأسبوعي التلقائي', en: 'Weekly auto payout', hintAr: 'يحتاج تشغيل التحويل للمصرف أيضًا.', hintEn: 'Needs bank payouts on too.' },
  savedPlaces: { ar: 'وصّلي يتذكر بابك', en: 'Saved customer places', hintAr: 'الزبون يحفظ موقعه مرة لطلباته من أي محل. المحل يرى المنطقة فقط.', hintEn: 'Customers save their door once, for orders from any shop. Shops see the area only.' },
  deliveryWindows: { ar: 'مواعيد التسليم', en: 'Delivery windows', hintAr: 'الزبون أو المحل يختار وقت الوصول، بأوقات الصلاة.', hintEn: 'The customer or the shop picks when it arrives, around prayer times.' },
  shopCards: { ar: 'بطاقة المحل الشهرية', en: 'Shop monthly card', hintAr: 'أرقام الشهر وبطاقات الإنجاز للمشاركة.', hintEn: 'The month’s numbers and milestone cards to share.' },
  driverMilestones: { ar: 'إنجازات السائق', en: 'Driver milestones', hintAr: 'بطاقات عند الأرقام المهمة.', hintEn: 'Cards at the big numbers.' },
  demandMap: { ar: 'خريطة الطلب', en: 'Demand map', hintAr: 'المناطق المزدحمة مظللة على خريطة السائق.', hintEn: 'Busy zones shaded on the driver’s map.' },
  whatsapp: { ar: 'رسائل واتساب', en: 'WhatsApp messages', hintAr: 'يحتاج موافقة Meta ومفاتيحها على الخادم. الرسائل النصية بديل تلقائي.', hintEn: 'Needs Meta’s approval and its keys on the server. Text messages are the automatic fallback.' },
  simpleOrder: { ar: 'طلب جديد مختصر', en: 'Simple new order', hintAr: 'الهاتف والمكان والفلوس فقط، والباقي تحت «خيارات أكثر». من يريد الشاشة الكاملة يختارها من حسابه.', hintEn: 'Phone, place and money only; the rest under “more options”. Anyone who prefers the full screen picks it in their account.' },
  bigButtons: { ar: 'أزرار كبيرة أثناء القيادة', en: 'Bigger buttons while driving', hintAr: 'خريطة واتصال ووصلت، والباقي تحت «المزيد».', hintEn: 'Map, call and arrived; the rest under “more”.' },
  shopGuide: { ar: 'طلب تدريبي للمتجر', en: 'First-order guide for shops', hintAr: 'خمس خطوات على الهاتف فقط: لا طلب ولا رسالة ولا مال.', hintEn: 'Five steps on the phone only: no order, no message, no money.' },
  practiceDelivery: { ar: 'توصيلة تدريبية للسائق', en: 'Practice delivery for drivers', hintAr: 'من العرض إلى التسليم، بلا طلب حقيقي. يمكن جعلها شرطًا قبل العمل، في الأسفل.', hintEn: 'From the offer to the door, without a real order. It can be made a must before work, below.' },
  invites: { ar: 'ادعُ متجرًا أو سائقًا', en: 'Invite a shop or a driver', hintAr: 'رمز ورابط لكل شخص. المكافأة لها مفتاح خاص في «مكافأة الدعوات».', hintEn: 'A code and a link for each person. The reward has its own switch under “Invite rewards”.' },
  orderCard: { ar: 'بطاقة الطلب على شاشة القفل', en: 'Order card on the lock screen', hintAr: 'إشعار واحد لكل طلب يتحدّث وحده، في هواتف أندرويد.', hintEn: 'One notification per order that updates itself, on Android phones.' },
};

const MODES: { mode: FeatureMode; ar: string; en: string }[] = [
  { mode: 'off', ar: 'مطفأ', en: 'Off' },
  { mode: 'chosen', ar: 'محلات وسائقون مختارون', en: 'Chosen shops and drivers' },
  { mode: 'everyone', ar: 'الجميع', en: 'Everyone' },
];

type NumberKey = Exclude<keyof FeatureNumbers, 'bankCutoff' | 'autoApproveSmall' | 'practiceRequired'>;
/** scale 1000: the API keeps money in dirhams; the form shows dinars. */
const NUMBERS: { group: [string, string]; fields: { key: NumberKey; ar: string; en: string; unit: [string, string]; scale?: number }[] }[] = [
  {
    group: ['عناوين المحل', 'Shop addresses'],
    fields: [
      { key: 'maxAddresses', ar: 'أقصى عدد عناوين للمحل', en: 'Most addresses per shop', unit: ['عناوين', 'addresses'] },
      { key: 'pinCheckMeters', ar: 'فحص الدبوس: البعد', en: 'Pin check: distance', unit: ['متر', 'm'] },
      { key: 'pinCheckPickups', ar: 'فحص الدبوس: استلامات متتالية', en: 'Pin check: pickups in a row', unit: ['مرات', 'pickups'] },
      { key: 'holdLeadMinutes', ar: 'إرسال الطلب المؤجل قبل فتح المحل بـ', en: 'Send a held order before the shop opens by', unit: ['دقيقة', 'min'] },
    ],
  },
  {
    group: ['خيارات التعامل والقياس', 'Handling and try at the door'],
    fields: [
      { key: 'inspectMinutes', ar: 'انتظار المعاينة (مجاني)', en: 'Look-before-paying wait (free)', unit: ['دقيقة', 'min'] },
      { key: 'tryFee5', ar: 'رسوم قياس 5 دقائق', en: 'Try-on fee, 5 minutes', unit: ['د.ل', 'LYD'], scale: 1000 },
      { key: 'tryFee10', ar: 'رسوم قياس 10 دقائق', en: 'Try-on fee, 10 minutes', unit: ['د.ل', 'LYD'], scale: 1000 },
      { key: 'keptSomeAcceptHours', ar: 'مهلة المحل لقبول "أخذ البعض"', en: 'Time for the shop to accept "kept some"', unit: ['ساعة', 'hours'] },
    ],
  },
  {
    group: ['المواقع المحفوظة والمواعيد', 'Saved places and windows'],
    fields: [
      { key: 'placesPerPhone', ar: 'مواقع محفوظة لكل رقم', en: 'Saved places per phone', unit: ['مواقع', 'places'] },
      { key: 'verifiedDoorMeters', ar: 'بعد الباب المتحقق منه', en: 'Verified-door distance', unit: ['متر', 'm'] },
      { key: 'placesExpireMonths', ar: 'حذف المواقع غير المستخدمة بعد', en: 'Delete unused places after', unit: ['شهر', 'months'] },
      { key: 'windowLeadMinutes', ar: 'بدء التوزيع قبل الموعد', en: 'Dispatch lead time before a window', unit: ['دقيقة', 'min'] },
      { key: 'exactSlotFee', ar: 'رسوم الموعد المحدد', en: 'Exact-slot charge', unit: ['د.ل', 'LYD'], scale: 1000 },
      { key: 'prayerOffsetMinutes', ar: 'تعديل أوقات الصلاة', en: 'Prayer time offset', unit: ['دقيقة', 'min'] },
    ],
  },
  {
    group: ['الرصيد والتحويل', 'Balance and payouts'],
    fields: [
      { key: 'claimsHoldHours', ar: 'مدة المراجعة قبل توفر المبلغ (0 = كاليوم)', en: 'Claims window before money is available (0 = as today)', unit: ['ساعة', 'hours'] },
      { key: 'freeTransfersPerWeek', ar: 'تحويلات مجانية في الأسبوع', en: 'Free transfers a week', unit: ['تحويل', 'transfers'] },
      { key: 'extraTransferFee', ar: 'رسوم التحويل الإضافي', en: 'Fee per extra transfer', unit: ['د.ل', 'LYD'], scale: 1000 },
      { key: 'secondApprovalAbove', ar: 'اعتماد المدير العام فوق', en: 'Super admin also approves above', unit: ['د.ل', 'LYD'], scale: 1000 },
      { key: 'accountHoldHours', ar: 'فترة الأمان للحساب الجديد أو المعدّل', en: 'Hold on a new or changed account', unit: ['ساعة', 'hours'] },
      { key: 'autoApproveBelow', ar: 'الاعتماد التلقائي تحت', en: 'Auto-approve below', unit: ['د.ل', 'LYD'], scale: 1000 },
      { key: 'newShopReviewDays', ar: 'مراجعة أول سحب للمحل الجديد خلال', en: 'Review a new shop’s first payout within', unit: ['يوم', 'days'] },
      { key: 'unusualPayoutFactor', ar: 'تنبيه عند سحب أكبر من المعتاد بـ', en: 'Flag a payout this many times the usual', unit: ['أضعاف', '×'] },
    ],
  },
  {
    group: ['البطاقات وواتساب', 'Cards and WhatsApp'],
    fields: [
      { key: 'monthlyCardMinimum', ar: 'أقل عدد توصيلات للبطاقة الشهرية', en: 'Monthly card minimum', unit: ['توصيلة', 'deliveries'] },
      { key: 'whatsappFallbackMinutes', ar: 'رسالة نصية بدل واتساب بعد', en: 'Text instead of WhatsApp after', unit: ['دقيقة', 'min'] },
    ],
  },
];
const ALL_FIELDS = NUMBERS.flatMap((g) => g.fields);

/** The next build's switches and numbers. Only the super admin changes them. */
export function FeaturesForm({ lang, canEdit }: { lang: Language; canEdit: boolean }) {
  const L = makeL(lang);
  const [view, setView] = useState<View | null>(null);
  const [numbers, setNumbers] = useState<Record<NumberKey, string> | null>(null);
  const [cutoff, setCutoff] = useState('12:00');
  const [autoSmall, setAutoSmall] = useState(false);
  const [practiceFirst, setPracticeFirst] = useState(false);
  const [phones, setPhones] = useState<Partial<Record<FeatureKey, string>>>({});
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [failed, setFailed] = useState(false);

  function load(v: View) {
    setView(v);
    setNumbers(Object.fromEntries(ALL_FIELDS.map((f) => [f.key, String(v.numbers[f.key] / (f.scale ?? 1))])) as Record<NumberKey, string>);
    setCutoff(v.numbers.bankCutoff);
    setAutoSmall(v.numbers.autoApproveSmall);
    setPracticeFirst(v.numbers.practiceRequired);
  }

  useEffect(() => {
    api<View>('/admin/settings/features').then((r) => (r.ok ? load(r.data) : setFailed(true)));
  }, []);

  if (!view || !numbers) {
    return (
      <div className="card">
        <h2>{L('الميزات الجديدة', 'New features')}</h2>
        <p className="muted">{failed ? L('تعذر التحميل.', 'Could not load.') : L('جارٍ التحميل…', 'Loading…')}</p>
      </div>
    );
  }

  const name = (id: string) => {
    const p = view.people.find((x) => x.id === id);
    return p ? `${p.name ?? p.phone} · ${p.role === 'driver' ? L('سائق', 'driver') : L('محل', 'shop')}` : id.slice(0, 8);
  };
  const setSwitch = (f: FeatureKey, patch: Partial<FeatureSettings['switches'][FeatureKey]>) =>
    setView({ ...view, switches: { ...view.switches, [f]: { ...view.switches[f], ...patch } } });

  async function addPerson(f: FeatureKey) {
    const phone = phones[f]?.trim();
    if (!phone) return;
    const r = await api<Person>(`/admin/settings/features/person?phone=${encodeURIComponent(phone)}`);
    if (!r.ok) {
      setMessage({ ok: false, text: r.error === 'not_found' ? L('لا يوجد محل أو سائق بهذا الرقم.', 'No shop or driver has this number.') : errorMessage(lang, r.error) });
      return;
    }
    setMessage(null);
    const sw = view!.switches[f];
    setView({
      ...view!,
      people: view!.people.some((p) => p.id === r.data.id) ? view!.people : [...view!.people, r.data],
      switches: { ...view!.switches, [f]: { ...sw, chosen: sw.chosen.includes(r.data.id) ? sw.chosen : [...sw.chosen, r.data.id] } },
    });
    setPhones({ ...phones, [f]: '' });
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const body: FeatureSettings = {
      switches: view!.switches,
      numbers: {
        ...(Object.fromEntries(ALL_FIELDS.map((f) => [f.key, f.key === 'unusualPayoutFactor' ? Number(numbers![f.key]) : Math.round(Number(numbers![f.key]) * (f.scale ?? 1))])) as Record<NumberKey, number>),
        bankCutoff: cutoff,
        autoApproveSmall: autoSmall,
        practiceRequired: practiceFirst,
      },
    };
    const res = await api<View>('/admin/settings/features', { method: 'PUT', body: JSON.stringify(body) });
    if (res.ok) load(res.data);
    setMessage(res.ok ? { ok: true, text: L('حُفظ. يصل للتطبيقات خلال دقيقة.', 'Saved. The apps get it within a minute.') } : { ok: false, text: errorMessage(lang, res.error) });
  }

  return (
    <form className="card" onSubmit={save}>
      <h2>{L('الميزات الجديدة', 'New features')}</h2>
      <p className="muted">
        {L(
          'كل ميزة تبدأ مطفأة. جرّبها على محل وسائق مختارين، ثم شغّلها للجميع. الإطفاء يرجّع الوضع القديم خلال دقيقة.',
          'Every feature starts off. Try it on chosen shops and drivers, then turn it on for everyone. Switching off brings the old behaviour back within a minute.',
        )}
      </p>
      <div className="feature-list">
        {FEATURES.map((f) => {
          const sw = view.switches[f];
          return (
            <fieldset key={f} className="feature-row">
              <legend>{L(NAMES[f].ar, NAMES[f].en)}</legend>
              <span className="hint">{L(NAMES[f].hintAr, NAMES[f].hintEn)}</span>
              <div className="seg seg-radio" role="radiogroup" aria-label={L(NAMES[f].ar, NAMES[f].en)}>
                {MODES.map((m) => (
                  <label key={m.mode} className={sw.mode === m.mode ? 'on' : ''}>
                    <input type="radio" name={`mode-${f}`} checked={sw.mode === m.mode} disabled={!canEdit} onChange={() => setSwitch(f, { mode: m.mode })} /> {L(m.ar, m.en)}
                  </label>
                ))}
              </div>
              {sw.mode === 'chosen' && (
                <div className="chosen">
                  {sw.chosen.length === 0 && <span className="muted">{L('لا أحد بعد: أضف محلًا أو سائقًا برقمه.', 'Nobody yet: add a shop or driver by phone.')}</span>}
                  {sw.chosen.map((id) => (
                    <span key={id} className="zone-chip">
                      {name(id)}
                      {canEdit && (
                        <button type="button" aria-label={L('إزالة', 'Remove')} onClick={() => setSwitch(f, { chosen: sw.chosen.filter((x) => x !== id) })}>
                          ×
                        </button>
                      )}
                    </span>
                  ))}
                  {canEdit && (
                    <span className="add-person">
                      <input inputMode="tel" placeholder="09X XXX XXXX" value={phones[f] ?? ''} onChange={(e) => setPhones({ ...phones, [f]: e.target.value })} />
                      <button type="button" className="ghost" onClick={() => addPerson(f)}>
                        {L('إضافة', 'Add')}
                      </button>
                    </span>
                  )}
                </div>
              )}
            </fieldset>
          );
        })}
      </div>

      {NUMBERS.map((g) => (
        <div key={g.group[1]}>
          <h3>{L(...g.group)}</h3>
          <div className="settings-grid">
            {g.fields.map((f) => (
              <label key={f.key}>
                {L(f.ar, f.en)}
                <span className="input-unit">
                  <input inputMode="decimal" value={numbers[f.key]} disabled={!canEdit} onChange={(e) => setNumbers({ ...numbers, [f.key]: e.target.value })} required />
                  <span>{L(...f.unit)}</span>
                </span>
              </label>
            ))}
            {g.group[1] === 'Balance and payouts' && (
              <>
                <label>
                  {L('إغلاق دفعة اليوم الساعة', 'Daily batch closes at')}
                  <input type="time" value={cutoff} disabled={!canEdit} onChange={(e) => setCutoff(e.target.value)} required />
                </label>
                <label className="check">
                  <input type="checkbox" checked={autoSmall} disabled={!canEdit} onChange={(e) => setAutoSmall(e.target.checked)} />{' '}
                  {L('اعتماد تلقائي للمبالغ الصغيرة من المحلات المتحقق منها', 'Auto-approve small payouts from verified shops')}
                </label>
              </>
            )}
          </div>
        </div>
      ))}
      <h3>{L('التوصيلة التدريبية', 'Practice delivery')}</h3>
      <label className="check">
        <input type="checkbox" checked={practiceFirst} disabled={!canEdit} onChange={(e) => setPracticeFirst(e.target.checked)} />{' '}
        {L('السائق الذي لم يوصّل من قبل يكملها قبل أن يبدأ العمل', 'A driver who has never delivered must finish it before going online')}
      </label>
      {canEdit && (
        <div className="actions" style={{ marginBlockStart: 20 }}>
          <button type="submit">{L('حفظ', 'Save')}</button>
        </div>
      )}
      {message && (
        <p className={message.ok ? 'muted' : 'error'} role="status">
          {message.text}
        </p>
      )}
    </form>
  );
}
