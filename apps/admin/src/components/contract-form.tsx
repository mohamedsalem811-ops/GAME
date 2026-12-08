'use client';

import { useEffect, useState } from 'react';
import { ContractSettings, errorMessage, Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

/** The driver contract text. Saving a change makes a new version; drivers who signed keep their copy. */
export function ContractForm({ lang, canEdit }: { lang: Language; canEdit: boolean }) {
  const L = makeL(lang);
  const [c, setC] = useState<ContractSettings | null>(null);
  const [text, setText] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    api<ContractSettings>('/admin/settings/contract').then((r) => {
      if (r.ok) {
        setC(r.data);
        setText(r.data.textAr);
      }
    });
  }, []);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const res = await api<ContractSettings>('/admin/settings/contract', { method: 'PUT', body: JSON.stringify({ textAr: text }) });
    if (res.ok) {
      const changed = res.data.version !== c?.version;
      setC(res.data);
      setMessage({ ok: true, text: changed ? L(`حُفظ كنسخة ${res.data.version}. السائقون الجدد يوقّعون هذه النسخة.`, `Saved as version ${res.data.version}. New drivers sign this version.`) : L('لا تغيير.', 'No change.') });
    } else setMessage({ ok: false, text: errorMessage(lang, res.error) });
  }

  return (
    <form className="card" onSubmit={save}>
      <h2>{L('عقد السائق', 'Driver contract')}</h2>
      <p className="muted">
        {L(
          'يوقّعه السائق على الشاشة في المكتب قبل التفعيل. كل تعديل يصبح نسخة جديدة، ومن وقّع قبلها تبقى نسخته كما وقّعها. النص الحالي مسودة: راجعه مع محامٍ قبل التجربة.',
          'Drivers sign it on screen at the office before activation. Each change becomes a new version; drivers who signed earlier keep their copy as signed. The current text is a draft: review it with a lawyer before the pilot.',
        )}
      </p>
      {!c ? (
        <p className="muted">{L('جارٍ التحميل…', 'Loading…')}</p>
      ) : (
        <>
          <p className="muted small">{L(`النسخة ${c.version}`, `Version ${c.version}`)}</p>
          <textarea dir="rtl" rows={18} value={text} disabled={!canEdit} onChange={(e) => setText(e.target.value)} minLength={50} required aria-label={L('نص العقد', 'Contract text')} />
          {canEdit && <div className="actions" style={{ marginBlockStart: 12 }}><button type="submit">{L('احفظ كنسخة جديدة', 'Save as a new version')}</button></div>}
          {message && <p className={message.ok ? 'muted' : 'error'} role="status">{message.text}</p>}
        </>
      )}
    </form>
  );
}
