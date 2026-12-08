'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { errorMessage, FinanceSettings, Language, WEEKDAYS } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

type NumKey = 'driverCashLimit' | 'settlementHours' | 'payoutMinimum';
/** scale: the API keeps money in dirhams; the form shows dinars. */
const NUMBERS: { key: NumKey; unit: [string, string]; ar: string; en: string; hintAr: string; hintEn: string; scale?: number }[] = [
  { key: 'driverCashLimit', unit: ['د.ل', 'LYD'], scale: 1000, ar: 'أقصى نقد مع السائق', en: 'Most cash a driver holds', hintAr: 'إذا تجاوزه السائق تتوقف العروض حتى يسلّم النقد.', hintEn: 'Above this, offers stop until the driver hands the cash in.' },
  { key: 'settlementHours', unit: ['ساعة', 'hours'], ar: 'مهلة تسليم النقد', en: 'Time to hand cash in', hintAr: 'من أول مبلغ يحمله السائق. بعدها تتوقف العروض.', hintEn: 'From the first cash the driver holds. After that, offers stop.' },
  { key: 'payoutMinimum', unit: ['د.ل', 'LYD'], scale: 1000, ar: 'أقل مبلغ للدفع للتاجر', en: 'Smallest seller payout', hintAr: 'الأرصدة الأصغر تنتظر يوم الدفع التالي.', hintEn: 'Smaller balances wait for the next payout day.' },
];

/** Cash limits, payout days and bank details; the super admin changes them, others read them. */
export function FinanceForm({ lang, canEdit }: { lang: Language; canEdit: boolean }) {
  const router = useRouter();
  const L = makeL(lang);
  const [s, setS] = useState<FinanceSettings | null>(null);
  const [nums, setNums] = useState<Record<NumKey, string> | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api<FinanceSettings>('/admin/settings/finance').then((r) => {
      if (!r.ok) return;
      setS(r.data);
      setNums(Object.fromEntries(NUMBERS.map((f) => [f.key, String(r.data[f.key] / (f.scale ?? 1))])) as Record<NumKey, string>);
    });
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!s || !nums) return;
    const body: FinanceSettings = { ...s, ...Object.fromEntries(NUMBERS.map((f) => [f.key, Math.round(Number(nums[f.key]) * (f.scale ?? 1))])) };
    const res = await api<FinanceSettings>('/admin/settings/finance', { method: 'PUT', body: JSON.stringify(body) });
    if (res.ok) router.refresh();
    if (res.ok) setS(res.data);
    setMessage(res.ok ? { ok: true, text: L('حُفظ. يسري فورًا.', 'Saved. It applies at once.') } : { ok: false, text: errorMessage(lang, res.error) });
  }

  const toggleDay = (d: number) => {
    if (!s) return;
    const days = s.payoutDays.includes(d) ? s.payoutDays.filter((x) => x !== d) : [...s.payoutDays, d].sort();
    if (days.length) setS({ ...s, payoutDays: days });
  };
  const text = (group: 'bank' | 'cashPoint', key: string, ar: string, en: string, dirLtr = false) => (
    <label>
      {L(ar, en)}
      <input
        dir={dirLtr ? 'ltr' : undefined}
        value={(s![group] as Record<string, string>)[key]}
        disabled={!canEdit}
        onChange={(e) => setS({ ...s!, [group]: { ...s![group], [key]: e.target.value } })}
      />
    </label>
  );

  return (
    <form className="card" onSubmit={save}>
      <h2>{L('المال والدفعات', 'Money and payouts')}</h2>
      <p className="muted">
        {L(
          'حصة السائق ورسوم الإلغاء والإرجاع والانتظار في إعدادات الأسعار أعلاه. هنا: النقد مع السائقين، ودفعات التجار، وحساب التحويلات.',
          "The driver's share and the cancellation, return and waiting fees are in the price settings above. Here: cash with drivers, seller payouts and the transfer account.",
        )}
      </p>
      {!s || !nums ? (
        <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>
      ) : (
        <>
          <div className="settings-grid">
            {NUMBERS.map((f) => (
              <label key={f.key}>
                {L(f.ar, f.en)}
                <span className="input-unit">
                  <input inputMode="decimal" value={nums[f.key]} disabled={!canEdit} onChange={(e) => setNums({ ...nums, [f.key]: e.target.value })} required />
                  <span>{L(...f.unit)}</span>
                </span>
                <span className="hint">{L(f.hintAr, f.hintEn)}</span>
              </label>
            ))}
          </div>

          <fieldset className="days" disabled={!canEdit}>
            <legend>{L('أيام الدفع للتجار', 'Seller payout days')}</legend>
            {WEEKDAYS.map(([ar, en], d) => (
              <button type="button" key={d} className={s.payoutDays.includes(d) ? 'day on' : 'day'} aria-pressed={s.payoutDays.includes(d)} onClick={() => toggleDay(d)}>
                {L(ar, en)}
              </button>
            ))}
          </fieldset>

          <label className="check" style={{ marginBlockStart: 16 }}>
            <input type="checkbox" checked={s.transferBeforeDelivery} disabled={!canEdit} onChange={(e) => setS({ ...s, transferBeforeDelivery: e.target.checked })} />{' '}
            {L('لا تسليم لطلبات التحويل قبل تأكيد وصول المال', 'No handover on transfer orders until the money is confirmed')}
            <span className="hint">{L('يؤكد قسم المالية التحويل من صفحة المال، ثم يُسمح للسائق بالتسليم.', 'Finance confirms the transfer on the Money page; then the driver can hand over.')}</span>
          </label>
          <label className="check" style={{ marginBlockStart: 12 }}>
            <input type="checkbox" checked={s.chargeWaiting} disabled={!canEdit} onChange={(e) => setS({ ...s, chargeWaiting: e.target.checked })} />{' '}
            {L('احسب رسوم الانتظار على التاجر', 'Charge sellers the waiting fee')}
            <span className="hint">{L('عند الاستلام وعند المستلم، بعد الانتظار المجاني. يأخذ السائق حصته منها.', 'At pickup and at drop-off, after the free waiting. The driver gets their share.')}</span>
          </label>

          <h3 className="sub">{L('حساب وصّلي البنكي للتحويلات', "Wasly's bank account for transfers")}</h3>
          <p className="hint">{L('يظهر للمستلم في صفحة الموقع وصفحة التتبع مع المبلغ ورقم الطلب كمرجع.', 'Shown to the recipient on the location and tracking pages, with the amount and the order code as reference.')}</p>
          <div className="settings-grid">
            {text('bank', 'bankName', 'المصرف', 'Bank')}
            {text('bank', 'accountName', 'اسم الحساب', 'Account name')}
            {text('bank', 'accountNumber', 'رقم الحساب', 'Account number', true)}
            {text('bank', 'iban', 'IBAN', 'IBAN', true)}
          </div>

          <h3 className="sub">{L('مكتب تسليم النقد', 'Cash point office')}</h3>
          <p className="hint">{L('يظهر للسائق في شاشة المال.', "Shown to drivers on their money screen.")}</p>
          <div className="settings-grid">
            {text('cashPoint', 'address', 'العنوان', 'Address')}
            {text('cashPoint', 'hours', 'أوقات العمل', 'Opening hours')}
          </div>

          {canEdit && <div className="actions" style={{ marginBlockStart: 20 }}><button type="submit">{L('حفظ', 'Save')}</button></div>}
          {message && <p className={message.ok ? 'muted' : 'error'} role="status">{message.text}</p>}
        </>
      )}
    </form>
  );
}
