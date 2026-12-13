'use client';

import { useEffect, useState } from 'react';
import { errorMessage, Language, WebsiteSettings } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

type TextKey = Exclude<keyof WebsiteSettings, 'showPrices'>;

/** What the public website shows. Anything left empty is hidden there. */
export function WebsiteForm({ lang, canEdit }: { lang: Language; canEdit: boolean }) {
  const L = makeL(lang);
  const [s, setS] = useState<WebsiteSettings | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api<WebsiteSettings>('/admin/settings/website').then((r) => r.ok && setS(r.data));
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const res = await api<WebsiteSettings>('/admin/settings/website', { method: 'PUT', body: JSON.stringify(s) });
    if (res.ok) setS(res.data);
    setMessage(res.ok ? { ok: true, text: L('حُفظ. يظهر في الموقع الآن.', 'Saved. The website shows it now.') } : { ok: false, text: errorMessage(lang, res.error) });
  }

  const field = (key: TextKey, ar: string, en: string, hint: [string, string], ltr = false) => (
    <label>
      {L(ar, en)}
      <input value={s?.[key] ?? ''} dir={ltr ? 'ltr' : undefined} disabled={!canEdit} onChange={(e) => setS({ ...s!, [key]: e.target.value })} />
      <span className="hint">{L(...hint)}</span>
    </label>
  );
  const empty: [string, string] = ['اتركه فارغًا ليظهر «قريبًا».', 'Leave empty to show “coming soon”.'];

  return (
    <form className="card" id="website" onSubmit={save}>
      <h2>{L('الموقع wasl.com.ly', 'Website wasl.com.ly')}</h2>
      <p className="muted">
        {L(
          'ما يظهر في الصفحة الرئيسية للموقع. عنوان المكتب وأوقاته من «مكتب تسجيل السائقين»، والأسعار من «المناطق والأسعار». الحقل الفارغ لا يظهر.',
          'What the website home page shows. The office address and hours come from “Driver registration office”, the prices from “Zones and prices”. An empty field is not shown.',
        )}{' '}
        <a href="https://wasl.com.ly" target="_blank" rel="noreferrer">{L('افتح الموقع', 'Open the website')}</a>
      </p>
      {!s ? (
        <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>
      ) : (
        <>
          <label className="check">
            <input type="checkbox" checked={s.showPrices} disabled={!canEdit} onChange={(e) => setS({ ...s, showPrices: e.target.checked })} />{' '}
            {L('اعرض حاسبة الأسعار في الموقع', 'Show the price checker on the website')}
            <span className="hint">{L('شغّلها بعد اعتماد الأسعار. قبلها يظهر «الأسعار قريبًا».', 'Turn it on once prices are approved. Until then it says “prices coming soon”.')}</span>
          </label>
          <div className="settings-grid" style={{ marginBlockStart: 16 }}>
            {field('supportWhatsapp', 'واتساب الدعم', 'Support WhatsApp', ['رقم ليبي، مثل 0911234567.', 'A Libyan number, like 0911234567.'], true)}
            {field('sellerAndroidUrl', 'تطبيق التجار على Google Play', 'Seller app on Google Play', empty, true)}
            {field('sellerIosUrl', 'تطبيق التجار على App Store', 'Seller app on the App Store', empty, true)}
            {field('driverAndroidUrl', 'تطبيق السائقين على Google Play', 'Driver app on Google Play', empty, true)}
            {field('driverIosUrl', 'تطبيق السائقين على App Store', 'Driver app on the App Store', empty, true)}
            {field('driverBonusAr', 'مكافأة السائقين (عربي)', 'Driver bonus (Arabic)', ['مثلًا: حد أدنى 15 د.ل في الساعة وقت الذروة في أول شهر.', 'For example: at least 15 LYD an hour at peak times in the first month.'])}
            {field('driverBonusEn', 'مكافأة السائقين (إنجليزي)', 'Driver bonus (English)', ['يظهر في نسخة الموقع الإنجليزية.', 'Shown on the English version of the site.'])}
          </div>
          {canEdit && <div className="actions" style={{ marginBlockStart: 20 }}><button type="submit">{L('حفظ', 'Save')}</button></div>}
          {message && <p className={message.ok ? 'muted' : 'error'} role="status">{message.text}</p>}
        </>
      )}
    </form>
  );
}
