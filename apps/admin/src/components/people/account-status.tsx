'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { errorMessage, Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

/** Suspend with a reason, or reactivate. */
export function AccountStatus({ lang, path, status }: { lang: Language; path: string; status: string }) {
  const L = makeL(lang);
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: 'suspend' | 'activate') {
    setBusy(true);
    setError(null);
    const res = await api(`${path}/${action}`, { method: 'POST', body: action === 'suspend' ? JSON.stringify({ reason }) : undefined });
    setBusy(false);
    if (!res.ok) return setError(errorMessage(lang, res.error));
    setOpen(false);
    setReason('');
    router.refresh();
  }

  if (status === 'suspended') {
    return (
      <div className="actions">
        <button type="button" disabled={busy} onClick={() => run('activate')}>{L('أعد التفعيل', 'Reactivate')}</button>
        {error && <p className="error">{error}</p>}
      </div>
    );
  }
  return open ? (
    <form className="inline-action" onSubmit={(e) => { e.preventDefault(); run('suspend'); }}>
      <label>
        {L('سبب الإيقاف', 'Reason')}
        <input value={reason} onChange={(e) => setReason(e.target.value)} minLength={2} maxLength={300} required autoFocus />
      </label>
      <div className="actions">
        <button type="submit" className="danger" disabled={busy}>{L('أوقف الحساب', 'Suspend')}</button>
        <button type="button" className="btn-secondary" onClick={() => setOpen(false)}>{L('تراجع', 'Cancel')}</button>
      </div>
      {error && <p className="error">{error}</p>}
    </form>
  ) : (
    <button type="button" className="btn-secondary" onClick={() => setOpen(true)}>{L('أوقف الحساب…', 'Suspend…')}</button>
  );
}
