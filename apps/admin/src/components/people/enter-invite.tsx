'use client';

import { useState } from 'react';
import { errorMessage, Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

/** The office enters a friend's invite code for a new shop or driver. */
export function EnterInvite({ lang, userId }: { lang: Language; userId: string }) {
  const L = makeL(lang);
  const [code, setCode] = useState('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    const r = await api(`/admin/people/${userId}/invite`, { method: 'POST', body: JSON.stringify({ code }) });
    if (r.ok) setCode('');
    setMessage(r.ok ? { ok: true, text: L('سُجّلت الدعوة.', 'Invite recorded.') } : { ok: false, text: r.error === 'invalid_input' ? L('الرمز 6 حروف وأرقام.', 'A code is 6 letters and numbers.') : errorMessage(lang, r.error) });
  }

  return (
    <details>
      <summary>{L('عنده رمز دعوة', 'They have an invite code')}</summary>
      <form className="actions" onSubmit={send}>
        <input dir="ltr" aria-label={L('رمز الدعوة', 'Invite code')} placeholder="ABC234" value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} maxLength={8} required style={{ maxWidth: 140 }} />
        <button type="submit" className="btn-secondary">{L('سجّل', 'Record')}</button>
      </form>
      {message && <p className={message.ok ? 'muted' : 'error'} role="status">{message.text}</p>}
    </details>
  );
}
