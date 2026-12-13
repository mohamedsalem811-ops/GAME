'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { errorMessage, Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

/** Paused by the give-back rule: when it ends, and a button to lift it now. */
export function PauseNotice({ lang, driverId, until, canLift }: { lang: Language; driverId: string; until: string; canLift: boolean }) {
  const L = makeL(lang);
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const at = new Date(until).toLocaleString(lang === 'ar' ? 'ar-LY' : 'en-GB', { timeZone: 'Africa/Tripoli', weekday: 'long', hour: '2-digit', minute: '2-digit' });

  async function lift() {
    setBusy(true);
    setError(null);
    const res = await api(`/admin/drivers/${driverId}/unpause`, { method: 'POST' });
    setBusy(false);
    if (!res.ok) return setError(errorMessage(lang, res.error));
    router.refresh();
  }

  return (
    <section className="card" role="status">
      <h2>{L('موقوف مؤقتًا عن الطلبات', 'Paused from orders')}</h2>
      <p>
        {L(`أعاد طلبات كثيرة بعد قبولها، فأوقفته القاعدة تلقائيًا حتى ${at}. القاعدة تُعدَّل من الإعدادات.`, `They gave back too many orders after accepting, so the rule paused them until ${at}. The rule is in Settings.`)}
      </p>
      {canLift && (
        <div className="actions">
          <button type="button" disabled={busy} onClick={lift}>{L('ارفع الإيقاف الآن', 'Lift the pause now')}</button>
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </section>
  );
}
