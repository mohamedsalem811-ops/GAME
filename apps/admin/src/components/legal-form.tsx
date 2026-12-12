'use client';

import { useEffect, useState } from 'react';
import { errorMessage, Language, LegalSettings } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

type Values = { cap: string; years: string };

/**
 * The blanks the company lawyer fills in. The public terms and privacy pages read them live and show
 * "[يحدده المحامي]" until they are set. Changing the terms asks every seller to accept them again.
 */
export function LegalForm({ lang, canEdit }: { lang: Language; canEdit: boolean }) {
  const L = makeL(lang);
  const [saved, setSaved] = useState<LegalSettings | null>(null);
  const [values, setValues] = useState<Values | null>(null);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const show = (s: LegalSettings) => {
    setSaved(s);
    setValues({ cap: s.compensationCap === null ? '' : String(s.compensationCap / 1000), years: s.recordsYears === null ? '' : String(s.recordsYears) });
  };

  useEffect(() => {
    api<LegalSettings>('/admin/settings/legal').then((r) => r.ok && show(r.data));
  }, []);

  async function send(termsVersion: number, okText: string) {
    const cap = values!.cap.trim();
    const years = values!.years.trim();
    const body: LegalSettings = {
      compensationCap: cap === '' ? null : Math.round(Number(cap) * 1000),
      recordsYears: years === '' ? null : Number(years),
      termsVersion,
    };
    const res = await api<LegalSettings>('/admin/settings/legal', { method: 'PUT', body: JSON.stringify(body) });
    if (res.ok) show(res.data);
    setMessage(res.ok ? { ok: true, text: okText } : { ok: false, text: errorMessage(lang, res.error) });
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    void send(saved!.termsVersion, L('حُفظ. صفحتا الشروط والخصوصية تعرضان القيم الجديدة الآن.', 'Saved. The terms and privacy pages show the new values now.'));
  }

  function askAgain() {
    const sure = window.confirm(
      L(
        'سيُطلب من كل التجار قراءة الشروط والموافقة عليها من جديد قبل طلبهم التالي. استعمل هذا بعد أن يغيّر المحامي نص الشروط. متابعة؟',
        'Every seller will be asked to read and accept the terms again before their next order. Use this after the lawyer changes the terms. Continue?',
      ),
    );
    if (sure) void send(saved!.termsVersion + 1, L('سيوافق كل التجار على الشروط من جديد قبل طلبهم التالي.', 'Every seller will accept the terms again before their next order.'));
  }

  return (
    <form className="card" onSubmit={save}>
      <h2>{L('الشروط: ما يحدده المحامي', 'Terms: what the lawyer sets')}</h2>
      <p className="muted">
        {L(
          'تظهر هذه القيم في صفحتي الشروط والخصوصية على الموقع. قبل أن تُملأ تظهر مكانها عبارة «[يحدده المحامي]».',
          'These values appear in the terms and privacy pages on the website. Until they are filled in, “[to be set by the lawyer]” shows in their place.',
        )}
      </p>
      {!values || !saved ? (
        <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>
      ) : (
        <>
          <div className="settings-grid">
            <label>
              {L('أقصى تعويض للطرد الواحد', 'Most compensation per parcel')}
              <span className="input-unit">
                <input inputMode="decimal" value={values.cap} disabled={!canEdit} placeholder={L('لم يُحدد', 'Not set')} onChange={(e) => setValues({ ...values, cap: e.target.value })} />
                <span>{L('د.ل', 'LYD')}</span>
              </span>
              <span className="hint">{L('التعويض هو ثمن البضاعة المكتوب في الطلب، بحد أقصى هذا المبلغ. اتركه فارغًا حتى يحدده المحامي.', 'Compensation is the goods price in the order, up to this amount. Leave it empty until the lawyer sets it.')}</span>
            </label>
            <label>
              {L('مدة حفظ السجلات المالية', 'How long financial records are kept')}
              <span className="input-unit">
                <input inputMode="numeric" value={values.years} disabled={!canEdit} placeholder={L('لم يُحدد', 'Not set')} onChange={(e) => setValues({ ...values, years: e.target.value })} />
                <span>{L('سنة', 'years')}</span>
              </span>
              <span className="hint">{L('الطلبات والمبالغ والإيصالات والعقود الموقّعة، كما يطلب القانون. لا تُمحى حتى بعد حذف الحساب.', 'Orders, money, receipts and signed contracts, as the law requires. Kept even after an account is deleted.')}</span>
            </label>
          </div>
          <p className="muted small" style={{ marginBlockStart: 16 }}>
            {L(`نسخة الشروط الحالية: ${saved.termsVersion}.`, `Current terms version: ${saved.termsVersion}.`)}
          </p>
          {canEdit && (
            <div className="actions" style={{ marginBlockStart: 12 }}>
              <button type="submit">{L('حفظ', 'Save')}</button>
              <button type="button" className="ghost" onClick={askAgain}>
                {L('تغيّرت الشروط: اطلب من التجار الموافقة من جديد', 'Terms changed: ask sellers to accept again')}
              </button>
            </div>
          )}
          {message && <p className={message.ok ? 'muted' : 'error'} role="status">{message.text}</p>}
        </>
      )}
    </form>
  );
}
