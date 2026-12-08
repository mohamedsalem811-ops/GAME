'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { errorMessage, formatLyd, Language, lyd, PricingSettings } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

type Field = { key: keyof PricingSettings; unit: 'lyd' | 'percent' | 'minutes' | 'count'; ar: string; en: string; hintAr: string; hintEn: string };

const FIELDS: Field[] = [
  { key: 'driverSharePercent', unit: 'percent', ar: 'حصة السائق', en: "Driver's share", hintAr: 'من سعر التوصيل. الباقي لوصّلي.', hintEn: 'Of the delivery price. Wasly keeps the rest.' },
  { key: 'codFee', unit: 'lyd', ar: 'رسوم الدفع عند الاستلام', en: 'Cash-on-delivery fee', hintAr: 'تُخصم من التاجر حين يحصّل السائق ثمن البضاعة.', hintEn: "Charged to the seller when the driver collects the goods price." },
  { key: 'returnFeePercent', unit: 'percent', ar: 'رسوم الإرجاع', en: 'Return fee', hintAr: 'من سعر التوصيل، حين يفشل التسليم ويعود الطرد.', hintEn: 'Of the delivery price, when a delivery fails and the parcel goes back.' },
  { key: 'cancellationFee', unit: 'lyd', ar: 'رسوم الإلغاء', en: 'Cancellation fee', hintAr: 'حين يلغي التاجر بعد قبول السائق. الإلغاء قبله مجاني.', hintEn: 'When the seller cancels after a driver accepts. Free before that.' },
  { key: 'waitingFreeMinutes', unit: 'minutes', ar: 'انتظار مجاني', en: 'Free waiting', hintAr: 'دقائق ينتظرها السائق دون رسوم.', hintEn: 'Minutes the driver waits for free.' },
  { key: 'waitingFeePerBlock', unit: 'lyd', ar: 'رسوم الانتظار', en: 'Waiting fee', hintAr: 'لكل فترة بعد الانتظار المجاني.', hintEn: 'For each block after the free waiting.' },
  { key: 'waitingBlockMinutes', unit: 'minutes', ar: 'طول فترة الانتظار', en: 'Waiting block', hintAr: 'كل كم دقيقة تُحسب رسوم الانتظار.', hintEn: 'How many minutes each waiting fee covers.' },
  { key: 'maxCodPerOrder', unit: 'lyd', ar: 'أقصى مبلغ نقدي للطلب', en: 'Most cash per order', hintAr: 'أعلى ثمن بضاعة يحصّله السائق في طلب واحد.', hintEn: 'The highest goods price a driver collects on one order.' },
  { key: 'maxPiecesPerOrder', unit: 'count', ar: 'أقصى عدد قطع للطلب', en: 'Most pieces per order', hintAr: '', hintEn: '' },
];

export function SettingsForm({ lang, canEdit }: { lang: Language; canEdit: boolean }) {
  const router = useRouter();
  const L = makeL(lang);
  const [values, setValues] = useState<Record<string, string> | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api<PricingSettings>('/admin/settings/pricing').then((r) => {
      if (r.ok) setValues(Object.fromEntries(FIELDS.map((f) => [f.key, f.unit === 'lyd' ? formatLyd(r.data[f.key]) : String(r.data[f.key])])));
    });
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!values) return;
    const body = Object.fromEntries(FIELDS.map((f) => [f.key, f.unit === 'lyd' ? lyd(Number(values[f.key])) : Number(values[f.key])]));
    const res = await api('/admin/settings/pricing', { method: 'PUT', body: JSON.stringify(body) });
    if (res.ok) router.refresh();
    setMessage(res.ok ? { ok: true, text: L('حُفظت الإعدادات وتسري على الطلبات الجديدة.', 'Settings saved. They apply to new orders.') } : { ok: false, text: errorMessage(lang, res.error) });
  }

  const unit = (u: Field['unit']) => ({ lyd: L('دينار', 'LYD'), percent: '%', minutes: L('دقيقة', 'min'), count: L('قطعة', 'pcs') })[u];

  return (
    <form className="studio" onSubmit={save}>
      <header>
        <h1>{L('الرسوم والحدود', 'Fees and limits')}</h1>
        <p className="muted">{canEdit ? L('تسري التغييرات على الطلبات الجديدة فقط، وتُسجَّل في سجل التدقيق.', 'Changes apply to new orders only, and are recorded in the audit log.') : L('المدير العام وحده يغيّر هذه الإعدادات.', 'Only the super admin changes these settings.')}</p>
      </header>
      {!values ? (
        <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>
      ) : (
        <section className="card">
          <div className="settings-grid">
            {FIELDS.map((f) => (
              <label key={f.key}>
                {L(f.ar, f.en)}
                <span className="input-unit">
                  <input inputMode="decimal" value={values[f.key]} disabled={!canEdit} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} required />
                  <span>{unit(f.unit)}</span>
                </span>
                {(f.hintAr || f.hintEn) && <span className="hint">{L(f.hintAr, f.hintEn)}</span>}
              </label>
            ))}
          </div>
          {canEdit && <div className="actions" style={{ marginBlockStart: 20 }}><button type="submit">{L('حفظ', 'Save')}</button></div>}
          {message && <p className={message.ok ? 'muted' : 'error'}>{message.text}</p>}
        </section>
      )}
    </form>
  );
}
