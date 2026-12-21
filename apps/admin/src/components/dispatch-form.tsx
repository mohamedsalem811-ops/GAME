'use client';

import { useEffect, useState } from 'react';
import { DispatchSettings, errorMessage, Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

type Key = Exclude<keyof DispatchSettings, 'deliveryPhotoRequired' | 'trackingSms' | 'carsTakeMotorbikeOrders' | 'confirmAreaOrders'>;
/** scale: the API keeps money in dirhams; the form shows dinars. */
const FIELDS: { key: Key; unit: [string, string]; ar: string; en: string; hintAr: string; hintEn: string; scale?: number }[] = [
  { key: 'offerSeconds', unit: ['ثانية', 's'], ar: 'وقت قبول العرض', en: 'Time to accept', hintAr: 'كم ثانية يرى السائق العرض قبل أن ينتقل لغيره.', hintEn: 'How long a driver sees an offer before it moves on.' },
  { key: 'driversPerRound', unit: ['سائق', 'drivers'], ar: 'سائقون في كل جولة', en: 'Drivers per round', hintAr: 'يصلهم العرض معًا، وأول من يقبل يأخذه.', hintEn: 'They get the offer together; the first to accept gets it.' },
  { key: 'startRadiusKm', unit: ['كم', 'km'], ar: 'نطاق البحث الأول', en: 'First search radius', hintAr: 'حول مكان الاستلام.', hintEn: 'Around the pickup.' },
  { key: 'radiusStepKm', unit: ['كم', 'km'], ar: 'زيادة النطاق كل جولة', en: 'Radius grows by', hintAr: 'كلما مرّ وقت قبول دون سائق.', hintEn: 'Each time the accept time passes without a driver.' },
  { key: 'maxRadiusKm', unit: ['كم', 'km'], ar: 'أقصى نطاق', en: 'Largest radius', hintAr: '', hintEn: '' },
  { key: 'alertAfterMinutes', unit: ['دقيقة', 'min'], ar: 'تنبيه بعد', en: 'Alert after', hintAr: 'يظهر الطلب بلا سائق كتنبيه في الطلبات.', hintEn: 'An order with no driver shows as an alert in Orders.' },
  { key: 'reofferMinutes', unit: ['دقيقة', 'min'], ar: 'إعادة العرض بعد', en: 'Offer again after', hintAr: 'بعد أن يصل البحث لأقصى نطاق، يُعرض الطلب من جديد على من فاتهم أو رفضوه.', hintEn: 'Once the search reaches the largest radius, drivers who missed or passed get it again.' },
  { key: 'bikeOnlyMinutes', unit: ['دقيقة', 'min'], ar: 'للدراجات وحدها أولًا', en: 'Motorbikes alone first', hintAr: 'بعدها تصل طلبات الدراجة لسائقي السيارات أيضًا (إن كان الخيار مفعّلًا).', hintEn: 'After this, motorbike orders also go to car drivers (when switched on below).' },
  { key: 'pinReminderMinutes', unit: ['دقيقة', 'min'], ar: 'تذكير الزبون بإرسال موقعه بعد', en: 'Remind the customer to send their pin after', hintAr: 'رسالة واحدة للزبون فيها رابط تحديد الموقع باسم المتجر. 0 يوقفها.', hintEn: 'One text to the customer with the pin link, in the shop’s name. 0 turns it off.' },
  { key: 'pinExpireHours', unit: ['ساعة', 'hours'], ar: 'إلغاء انتظار الموقع بعد', en: 'Cancel a pin wait after', hintAr: 'طلب لم يرسل زبونه موقعه يُلغى مجانًا بعد هذه المدة، ويُبلَّغ التاجر.', hintEn: 'An order whose customer never sent their pin is cancelled, free, and the seller is told.' },
  { key: 'confirmWaitMinutes', unit: ['دقيقة', 'min'], ar: 'إرسال طلب المنطقة دون تأكيد بعد', en: 'Send an unconfirmed area order after', hintAr: 'طلب لمنطقة بلا موقع لم يؤكده الزبون يُرسل للسائقين بعد هذه المدة بدل أن يُلغى. 0 ينتظر حتى وقت الإلغاء.', hintEn: 'An area order the customer hasn’t confirmed goes to drivers after this, instead of being cancelled. 0 waits until the cancel time.' },
  { key: 'releaseLimit', unit: ['طلبات', 'orders'], ar: 'إيقاف السائق بعد إرجاع', en: 'Pause a driver after giving back', hintAr: 'طلبات يعيدها السائق بعد قبولها خلال المدة أدناه. "التاجر غير جاهز" لا يُحسب. 0 يوقف القاعدة.', hintEn: 'Orders a driver gives back after accepting, within the window below. "Seller not ready" never counts. 0 turns the rule off.' },
  { key: 'releaseWindowDays', unit: ['يوم', 'days'], ar: 'خلال', en: 'Within', hintAr: 'المدة التي تُحسب فيها الطلبات المُعادة.', hintEn: 'How far back give-backs count.' },
  { key: 'releasePauseHours', unit: ['ساعة', 'hours'], ar: 'مدة الإيقاف', en: 'Pause for', hintAr: 'لا تصل السائق طلبات خلالها. يستطيع المكتب رفع الإيقاف من ملف السائق.', hintEn: 'No orders reach the driver meanwhile. The office can lift it from the driver’s file.' },
  { key: 'stopMaxMeters', unit: ['متر', 'm'], ar: 'أقصى بُعد عن نقطة التوقف', en: 'Most distance from the stop', hintAr: 'لا يستطيع السائق تسجيل الوصول أو التسليم أو التعذّر وهو أبعد من هذا. 0 يوقف الفحص.', hintEn: 'The driver can’t mark arrived, delivered or failed from farther away. 0 turns the check off.' },
  { key: 'failMinCalls', unit: ['مكالمات', 'calls'], ar: 'مكالمات قبل إلغاء التسليم', en: 'Calls before a failed delivery', hintAr: 'إذا لم يرد المستلم أو كان العنوان خطأ، يتصل السائق هذا العدد من المرات أولًا.', hintEn: 'If the recipient doesn’t answer or the address is wrong, the driver calls this many times first.' },
  { key: 'failWaitMinutes', unit: ['دقيقة', 'min'], ar: 'انتظار قبل إلغاء التسليم', en: 'Wait before a failed delivery', hintAr: 'دقائق ينتظرها السائق عند المستلم قبل أن يُسمح له بالإلغاء.', hintEn: 'Minutes the driver waits at the drop-off before it can be marked failed.' },
  { key: 'deliveryCodeFrom', unit: ['د.ل', 'LYD'], scale: 1000, ar: 'رمز الاستلام من قيمة', en: 'Delivery code from', hintAr: 'الطلبات التي قيمة بضاعتها هذا المبلغ أو أكثر تحتاج رمزًا من 4 أرقام يعطيه المستلم للسائق.', hintEn: 'Orders with goods worth this or more need a 4-digit code the recipient gives the driver.' },
  { key: 'stalledMinutes', unit: ['دقيقة', 'min'], ar: 'برج المراقبة: سائق لا يتحرك', en: 'Tower: driver not moving', hintAr: 'ينبّه البرج إذا لم يتحرك سائق معه طلب طوال هذه المدة.', hintEn: 'The tower flags a driver with an order who has not moved for this long.' },
  { key: 'pinWaitMinutes', unit: ['دقيقة', 'min'], ar: 'برج المراقبة: انتظار موقع الزبون', en: 'Tower: waiting for the pin', hintAr: 'طلب ينتظر أن يرسل الزبون موقعه طوال هذه المدة.', hintEn: 'An order still waiting for the recipient to send their location.' },
  { key: 'pickupWaitMinutes', unit: ['دقيقة', 'min'], ar: 'برج المراقبة: انتظار عند التاجر', en: 'Tower: waiting at pickup', hintAr: 'السائق وصل للتاجر ولم يستلم الطرد بعد.', hintEn: 'The driver is at the seller and has not picked up yet.' },
  { key: 'dropWaitMinutes', unit: ['دقيقة', 'min'], ar: 'برج المراقبة: انتظار عند الزبون', en: 'Tower: waiting at drop-off', hintAr: 'السائق عند الزبون ولم يسلّم بعد — غالبًا لا يرد.', hintEn: 'The driver is at the recipient and has not delivered — usually no answer.' },
];

/** How orders reach drivers; the super admin changes it, others read it. */
export function DispatchForm({ lang, canEdit }: { lang: Language; canEdit: boolean }) {
  const L = makeL(lang);
  const [values, setValues] = useState<Record<Key, string> | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [photoRequired, setPhotoRequired] = useState(false);
  const [trackingSms, setTrackingSms] = useState(true);
  const [carsTakeBikes, setCarsTakeBikes] = useState(true);
  const [confirmArea, setConfirmArea] = useState(true);

  useEffect(() => {
    api<DispatchSettings>('/admin/settings/dispatch').then((r) => {
      if (r.ok) setPhotoRequired(r.data.deliveryPhotoRequired);
      if (r.ok) setTrackingSms(r.data.trackingSms);
      if (r.ok) setCarsTakeBikes(r.data.carsTakeMotorbikeOrders);
      if (r.ok) setConfirmArea(r.data.confirmAreaOrders);
      if (r.ok) setValues(Object.fromEntries(FIELDS.map((f) => [f.key, String(r.data[f.key] / (f.scale ?? 1))])) as Record<Key, string>);
    });
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const body = { ...Object.fromEntries(FIELDS.map((f) => [f.key, Math.round(Number(values![f.key]) * (f.scale ?? 1))])), deliveryPhotoRequired: photoRequired, trackingSms, carsTakeMotorbikeOrders: carsTakeBikes, confirmAreaOrders: confirmArea };
    const res = await api<DispatchSettings>('/admin/settings/dispatch', { method: 'PUT', body: JSON.stringify(body) });
    setMessage(res.ok ? { ok: true, text: L('حُفظ. يسري على الجولة التالية.', 'Saved. It applies from the next round.') } : { ok: false, text: errorMessage(lang, res.error) });
  }

  return (
    <form className="card" onSubmit={save}>
      <h2>{L('توزيع الطلبات على السائقين', 'Sending orders to drivers')}</h2>
      <p className="muted">{L('يُعرض كل طلب على أقرب السائقين المتصلين بالمركبة المطلوبة، ويتسع البحث مع الوقت.', 'Each order is offered to the nearest online drivers with the right vehicle; the search widens with time.')}</p>
      {!values ? (
        <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>
      ) : (
        <>
          <div className="settings-grid">
            {FIELDS.map((f) => (
              <label key={f.key}>
                {L(f.ar, f.en)}
                <span className="input-unit">
                  <input inputMode="decimal" value={values[f.key]} disabled={!canEdit} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} required />
                  <span>{L(...f.unit)}</span>
                </span>
                {f.hintAr && <span className="hint">{L(f.hintAr, f.hintEn)}</span>}
              </label>
            ))}
          </div>
          <label className="check" style={{ marginBlockStart: 16 }}>
            <input type="checkbox" checked={photoRequired} disabled={!canEdit} onChange={(e) => setPhotoRequired(e.target.checked)} />{' '}
            {L('صورة الطرد عند التسليم إجبارية', 'A parcel photo at delivery is required')}
            <span className="hint">{L('عند الإيقاف تبقى الصورة اختيارية للسائق. صور الاستلام والمحاولة والإرجاع إجبارية دائمًا.', 'When off, the photo is optional for the driver. Pickup, attempt and return photos are always required.')}</span>
          </label>
          <label className="check" style={{ marginBlockStart: 12 }}>
            <input type="checkbox" checked={trackingSms} disabled={!canEdit} onChange={(e) => setTrackingSms(e.target.checked)} />{' '}
            {L('أرسل للزبون رابط التتبع برسالة نصية عند الاستلام', 'Text the customer the tracking link at pickup')}
            <span className="hint">{L('رسالة واحدة لكل طلب. عند الإيقاف يستطيع التاجر إرسال الرابط بنفسه من التطبيق.', 'One message per order. When off, the seller can still share the link from the app.')}</span>
          </label>
          <label className="check" style={{ marginBlockStart: 12 }}>
            <input type="checkbox" checked={carsTakeBikes} disabled={!canEdit} onChange={(e) => setCarsTakeBikes(e.target.checked)} />{' '}
            {L('سائقو السيارات يأخذون طلبات الدراجات أيضًا', 'Car drivers also get motorbike orders')}
            <span className="hint">{L('بعد أن تأخذ الدراجات وقتها وحدها. السعر يبقى سعر الدراجة.', 'After motorbikes had their minutes alone. The price stays the motorbike price.')}</span>
          </label>
          <label className="check" style={{ marginBlockStart: 12 }}>
            <input type="checkbox" checked={confirmArea} disabled={!canEdit} onChange={(e) => setConfirmArea(e.target.checked)} />{' '}
            {L('طلبات المنطقة بدون دبوس تنتظر تأكيد الزبون', 'Area orders without a pin wait for the customer to confirm')}
            <span className="hint">
              {L(
                'يصل الزبون رابط يضع فيه موقعه أو يضغط «أنا جاهز». لا يخرج السائق قبل ذلك، فتقل المشاوير الضائعة. التذكير والإلغاء كما في انتظار الدبوس أعلاه.',
                'The customer gets a link to drop a pin or tap “I’m ready”. No driver goes out before that, so fewer wasted trips. The reminder and cancel times are the pin-wait ones above.',
              )}
            </span>
          </label>
          {canEdit && <div className="actions" style={{ marginBlockStart: 20 }}><button type="submit">{L('حفظ', 'Save')}</button></div>}
          {message && <p className={message.ok ? 'muted' : 'error'} role="status">{message.text}</p>}
        </>
      )}
    </form>
  );
}
