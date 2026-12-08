'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { errorMessage, Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

/** Erases a seller's or driver's personal details for good. Refused by the server while orders or money are open. */
export function DeleteAccount({ lang, userId, requested }: { lang: Language; userId: string; requested: boolean }) {
  const L = makeL(lang);
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    if (
      !confirm(
        L(
          'حذف الحساب نهائيًا: يُمحى الاسم والهاتف وأماكن الاستلام والحساب البنكي وأوراق السائق. تبقى الطلبات والسجلات المالية والعقد الموقّع دون بياناته. لا يمكن التراجع.',
          'Delete the account for good: name, phone, pickup places, bank account and driver papers are erased. Orders, money records and the signed contract stay, without their details. This cannot be undone.',
        ),
      )
    )
      return;
    setBusy(true);
    setError(null);
    const res = await api(`/admin/people/${userId}/delete`, { method: 'POST' });
    setBusy(false);
    if (!res.ok) return setError(errorMessage(lang, res.error));
    router.refresh();
  }

  return (
    <div className="actions">
      <button type="button" className={requested ? 'danger' : 'btn-secondary'} disabled={busy} onClick={run}>
        {L('احذف الحساب…', 'Delete account…')}
      </button>
      {error && <p className="error">{error}</p>}
    </div>
  );
}
