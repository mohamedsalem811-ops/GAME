'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

/** Marks an error fixed; it opens again by itself if it happens again. */
export function ResolveError({ fingerprint, lang }: { fingerprint: string; lang: Language }) {
  const L = makeL(lang);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await api(`/admin/errors/${fingerprint}/resolve`, { method: 'POST' });
        setBusy(false);
        router.refresh();
      }}
    >
      {L('تم الإصلاح', 'Mark fixed')}
    </button>
  );
}
