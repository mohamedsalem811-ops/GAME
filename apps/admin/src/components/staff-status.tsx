'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { errorMessage, Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

/** Stop a staff account (signed out everywhere) or let it back in. Asks first. */
export function StaffStatusButton({ lang, id, suspended }: { lang: Language; id: string; suspended: boolean }) {
  const L = makeL(lang);
  const router = useRouter();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run() {
    setBusy(true);
    setError(null);
    const r = await api(`/admin/staff/${id}/${suspended ? 'activate' : 'suspend'}`, { method: 'POST' });
    setBusy(false);
    if (!r.ok) return setError(errorMessage(lang, r.error));
    setAsking(false);
    router.refresh();
  }

  if (suspended) return <button type="button" className="ghost" disabled={busy} onClick={run}>{L('أعد تفعيله', 'Let back in')}</button>;
  return (
    <span>
      {asking ? (
        <>
          <button type="button" className="danger" disabled={busy} onClick={run}>{L('نعم، أوقفه', 'Yes, stop')}</button>{' '}
          <button type="button" className="ghost" onClick={() => setAsking(false)}>{L('لا', 'No')}</button>
        </>
      ) : (
        <button type="button" className="ghost" onClick={() => setAsking(true)}>{L('أوقف الحساب', 'Stop account')}</button>
      )}
      {error && <span className="error small" role="alert"> {error}</span>}
    </span>
  );
}
