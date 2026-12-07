'use client';

import { useEffect, useState } from 'react';
import { DispatchSettings, errorMessage, Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

type Key = keyof DispatchSettings;
const FIELDS: { key: Key; unit: [string, string]; ar: string; en: string; hintAr: string; hintEn: string }[] = [
  { key: 'offerSeconds', unit: ['ثانية', 's'], ar: 'وقت قبول العرض', en: 'Time to accept', hintAr: 'كم ثانية يرى السائق العرض قبل أن ينتقل لغيره.', hintEn: 'How long a driver sees an offer before it moves on.' },
  { key: 'driversPerRound', unit: ['سائق', 'drivers'], ar: 'سائقون في كل جولة', en: 'Drivers per round', hintAr: 'يصلهم العرض معًا، وأول من يقبل يأخذه.', hintEn: 'They get the offer together; the first to accept gets it.' },
  { key: 'startRadiusKm', unit: ['كم', 'km'], ar: 'نطاق البحث الأول', en: 'First search radius', hintAr: 'حول مكان الاستلام.', hintEn: 'Around the pickup.' },
  { key: 'radiusStepKm', unit: ['كم', 'km'], ar: 'زيادة النطاق كل جولة', en: 'Radius grows by', hintAr: 'كلما مرّ وقت قبول دون سائق.', hintEn: 'Each time the accept time passes without a driver.' },
  { key: 'maxRadiusKm', unit: ['كم', 'km'], ar: 'أقصى نطاق', en: 'Largest radius', hintAr: '', hintEn: '' },
  { key: 'alertAfterMinutes', unit: ['دقيقة', 'min'], ar: 'تنبيه بعد', en: 'Alert after', hintAr: 'يظهر الطلب بلا سائق كتنبيه في الطلبات.', hintEn: 'An order with no driver shows as an alert in Orders.' },
];

/** How orders reach drivers; the super admin changes it, others read it. */
export function DispatchForm({ lang, canEdit }: { lang: Language; canEdit: boolean }) {
  const L = makeL(lang);
  const [values, setValues] = useState<Record<Key, string> | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api<DispatchSettings>('/admin/settings/dispatch').then((r) => {
      if (r.ok) setValues(Object.fromEntries(FIELDS.map((f) => [f.key, String(r.data[f.key])])) as Record<Key, string>);
    });
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const body = Object.fromEntries(FIELDS.map((f) => [f.key, Number(values![f.key])]));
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
          {canEdit && <div className="actions" style={{ marginBlockStart: 20 }}><button type="submit">{L('حفظ', 'Save')}</button></div>}
          {message && <p className={message.ok ? 'muted' : 'error'} role="status">{message.text}</p>}
        </>
      )}
    </form>
  );
}
