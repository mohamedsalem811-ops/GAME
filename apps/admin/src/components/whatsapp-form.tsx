'use client';

import { useEffect, useState } from 'react';
import { errorMessage, Language, WHATSAPP_TYPE_LABEL, WHATSAPP_TYPES, WhatsappAdminView } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

const STATUS: Record<string, [string, string, string]> = {
  APPROVED: ['معتمد', 'Approved', 'done'],
  PENDING: ['قيد مراجعة ميتا', 'Meta is reviewing', 'info'],
  REJECTED: ['مرفوض', 'Rejected', 'problem'],
  PAUSED: ['أوقفته ميتا مؤقتًا', 'Paused by Meta', 'problem'],
  DISABLED: ['عطّلته ميتا', 'Disabled by Meta', 'problem'],
  ERROR: ['لم يُقبل', 'Not accepted', 'problem'],
};

/** WhatsApp: what is missing, a switch per message type, and where each template stands with Meta. */
export function WhatsappForm({ lang, canEdit }: { lang: Language; canEdit: boolean }) {
  const L = makeL(lang);
  const [view, setView] = useState<WhatsappAdminView | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api<WhatsappAdminView>('/admin/whatsapp').then((r) => (r.ok ? setView(r.data) : setFailed(true)));
  }, []);

  async function send(path: string, init: RequestInit, done: string) {
    setBusy(true);
    setMessage(null);
    const r = await api<WhatsappAdminView>(path, init);
    setBusy(false);
    if (r.ok) setView(r.data);
    setMessage(r.ok ? { ok: true, text: done } : { ok: false, text: errorMessage(lang, r.error) });
  }

  return (
    <section className="card">
      <h2>{L('واتساب', 'WhatsApp')}</h2>
      {!view ? (
        <p className="muted">{failed ? L('تعذر التحميل.', 'Could not load.') : L('جارٍ التحميل…', 'Loading…')}</p>
      ) : (
        <>
          {view.configured ? (
            <p className="muted">
              {L(
                'المفاتيح محفوظة على السيرفر. الرسالة تذهب بواتساب حين تشغّل الميزة ويكون قالبها معتمدًا، وإلا فبرسالة نصية.',
                'The keys are on the server. A message goes on WhatsApp once the feature is on and its template is approved; otherwise by text.',
              )}
            </p>
          ) : (
            <p className="setup-banner" role="status">
              {L('غير موصول بعد، وكل شيء يذهب برسائل نصية. ينقص على السيرفر: ', 'Not connected yet, so everything goes by text. Missing on the server: ')}
              <bdi dir="ltr">{view.missing.join(', ')}</bdi>
            </p>
          )}
          <p className="small">
            {L('عنوان الـwebhook لصفحة ميتا: ', 'Webhook address for Meta’s page: ')}
            <code dir="ltr">{view.webhookUrl}</code>
          </p>

          <h3>{L('أنواع الرسائل', 'Message types')}</h3>
          <div className="actions" style={{ flexWrap: 'wrap' }}>
            {WHATSAPP_TYPES.map((t) => (
              <label key={t} className="check">
                <input
                  type="checkbox"
                  checked={view.settings.types[t]}
                  disabled={!canEdit || busy}
                  onChange={(e) => setView({ ...view, settings: { types: { ...view.settings.types, [t]: e.target.checked } } })}
                />
                {L(...WHATSAPP_TYPE_LABEL[t])}
              </label>
            ))}
          </div>

          <h3>{L('القوالب', 'Templates')}</h3>
          <div className="table-scroll">
            <table className="sim-table">
              <thead>
                <tr>
                  <th>{L('الرسالة', 'Message')}</th>
                  <th>{L('النص', 'Text')}</th>
                  <th>{L('الأزرار', 'Buttons')}</th>
                  <th>{L('عند ميتا', 'At Meta')}</th>
                </tr>
              </thead>
              <tbody>
                {view.templates.map((t) => {
                  const s = t.status ? (STATUS[t.status] ?? [t.status, t.status, 'info']) : null;
                  return (
                    <tr key={t.name}>
                      <td>{L(...WHATSAPP_TYPE_LABEL[t.type])}</td>
                      <td dir="rtl" lang="ar" style={{ whiteSpace: 'normal', minWidth: 260 }}>{t.text}</td>
                      <td dir="rtl" lang="ar">{t.buttons.join(' · ') || '—'}</td>
                      <td style={{ whiteSpace: 'normal' }}>
                        {s ? <span className={`status ${s[2]}`}>{L(s[0], s[1])}</span> : L('لم يُرسل بعد', 'Not sent yet')}
                        {t.reason && <span className="muted small" dir="ltr" style={{ display: 'block' }}>{t.reason}</span>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {canEdit && (
            <div className="actions">
              <button type="button" disabled={busy} onClick={() => send('/admin/whatsapp/settings', { method: 'PUT', body: JSON.stringify(view.settings) }, L('حُفظ.', 'Saved.'))}>
                {L('احفظ الأنواع', 'Save the types')}
              </button>
              <button
                type="button"
                className="btn-secondary"
                disabled={busy || !view.configured}
                onClick={() => send('/admin/whatsapp/templates', { method: 'POST', body: '{}' }, L('حُدّثت القوالب من ميتا.', 'Templates updated from Meta.'))}
              >
                {L('أرسل القوالب لميتا وحدّث حالتها', 'Send the templates to Meta and update')}
              </button>
            </div>
          )}
          {message && <p className={message.ok ? 'muted' : 'error'} role="status">{message.text}</p>}
        </>
      )}
    </section>
  );
}
