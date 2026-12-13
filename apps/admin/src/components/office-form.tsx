'use client';

import { useEffect, useState } from 'react';
import { errorMessage, Language, OfficeSettings } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

/** Where new drivers go to register; shown to them in the driver app. */
export function OfficeForm({ lang, canEdit }: { lang: Language; canEdit: boolean }) {
  const L = makeL(lang);
  const [office, setOffice] = useState<OfficeSettings | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api<OfficeSettings>('/admin/settings/office').then((r) => r.ok && setOffice(r.data));
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const res = await api<OfficeSettings>('/admin/settings/office', { method: 'PUT', body: JSON.stringify(office) });
    setMessage(res.ok ? { ok: true, text: L('حُفظ. يراه السائقون الجدد في التطبيق الآن.', 'Saved. New drivers see it in the app now.') } : { ok: false, text: errorMessage(lang, res.error) });
  }

  const field = (key: keyof OfficeSettings, ar: string, en: string, hint: [string, string], ltr = false) => (
    <label>
      {L(ar, en)}
      <input value={office?.[key] ?? ''} dir={ltr ? 'ltr' : undefined} disabled={!canEdit} onChange={(e) => setOffice({ ...office!, [key]: e.target.value })} />
      <span className="hint">{L(...hint)}</span>
    </label>
  );

  return (
    <form className="card" onSubmit={save}>
      <h2>{L('مكتب تسجيل السائقين', 'Driver registration office')}</h2>
      <p className="muted">{L('يظهر للسائق في التطبيق بعد أن يرسل طلب الانضمام، وفي الموقع wasl.com.ly.', 'Shown to drivers in the app after they send a join request, and on the website wasl.com.ly.')}</p>
      {!office ? (
        <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>
      ) : (
        <>
          <div className="settings-grid">
            {field('address', 'العنوان', 'Address', ['مثلًا: شارع الجمهورية، قرب…', 'For example: Jumhuriya Street, near…'])}
            {field('hours', 'أوقات الدوام', 'Opening hours', ['مثلًا: السبت إلى الخميس، 9 صباحًا إلى 5 مساءً', 'For example: Saturday to Thursday, 9am to 5pm'])}
            {field('phone', 'هاتف المكتب', 'Office phone', ['يتصل به السائق من التطبيق.', 'Drivers call it from the app.'], true)}
            {field('mapUrl', 'رابط الخريطة', 'Map link', ['انسخه من خرائط Google: مشاركة ← نسخ الرابط.', 'Copy it from Google Maps: Share → Copy link.'], true)}
          </div>
          {canEdit && <div className="actions" style={{ marginBlockStart: 20 }}><button type="submit">{L('حفظ', 'Save')}</button></div>}
          {message && <p className={message.ok ? 'muted' : 'error'} role="status">{message.text}</p>}
        </>
      )}
    </form>
  );
}
