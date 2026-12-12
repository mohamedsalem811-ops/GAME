'use client';

import { useState } from 'react';
import { CollectionSettings, errorMessage, Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

/** The days between payment notices, set by the super admin. */
export function CollectionSettingsForm({ lang, canEdit, initial }: { lang: Language; canEdit: boolean; initial: CollectionSettings }) {
  const L = makeL(lang);
  const [gap, setGap] = useState(String(initial.gapDays));
  const [final, setFinal] = useState(String(initial.finalDays));
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const res = await api<CollectionSettings>('/admin/collection/settings', { method: 'PUT', body: JSON.stringify({ gapDays: Number(gap), finalDays: Number(final) }) });
    setMessage(res.ok ? { ok: true, text: L('حُفظ. يسري على التنبيهات القادمة.', 'Saved. It applies to the next notices.') } : { ok: false, text: errorMessage(lang, res.error) });
  }

  return (
    <form className="card" onSubmit={save}>
      <h2>{L('مواعيد التنبيهات', 'Notice timing')}</h2>
      <p className="muted">{L('العقد ينص على 3 أيام لكل منهما. غيّرهما فقط إذا عدّل المحامي العقد.', 'The contract says 3 days for each. Change them only if the lawyer changes the contract.')}</p>
      <div className="settings-grid">
        <label>
          {L('بين كل تنبيه والذي يليه', 'Between one notice and the next')}
          <span className="input-unit">
            <input inputMode="numeric" value={gap} disabled={!canEdit} onChange={(e) => setGap(e.target.value)} required />
            <span>{L('أيام', 'days')}</span>
          </span>
        </label>
        <label>
          {L('المهلة في التنبيه الأخير', 'Time the final notice gives')}
          <span className="input-unit">
            <input inputMode="numeric" value={final} disabled={!canEdit} onChange={(e) => setFinal(e.target.value)} required />
            <span>{L('أيام', 'days')}</span>
          </span>
        </label>
      </div>
      {canEdit && <div className="actions" style={{ marginBlockStart: 20 }}><button type="submit">{L('حفظ', 'Save')}</button></div>}
      {message && <p className={message.ok ? 'muted' : 'error'} role="status">{message.text}</p>}
    </form>
  );
}
