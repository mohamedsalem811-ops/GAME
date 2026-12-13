'use client';

import { useState } from 'react';

/** "Lost the link?": the order number and the phone open the order's page. */
export function TrackLookup({ ar }: { ar: boolean }) {
  const L = (a: string, e: string) => (ar ? a : e);
  const [code, setCode] = useState('');
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function go(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch('/api/site/lookup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, phone }) }).catch(() => null);
    if (res?.ok) {
      const { path } = (await res.json()) as { path: string };
      if (/^\/[pt]\/[A-Za-z0-9_-]+$/.test(path)) {
        window.location.assign(path);
        return;
      }
    }
    setBusy(false);
    setError(
      !res
        ? L('تعذّر الاتصال. حاول مجددًا.', 'Could not connect. Try again.')
        : res.status === 429
          ? L('محاولات كثيرة. انتظر قليلًا ثم حاول.', 'Too many tries. Wait a little and try again.')
          : res.status === 400
            ? L('تأكد من رقم الطلب ورقم الهاتف.', 'Check the order number and the phone number.')
            : L('لم نجد طلبًا بهذا الرقم وهذا الهاتف.', 'We found no order with this number and phone.'),
    );
  }

  return (
    <form className="site-card" onSubmit={go}>
      <h2 className="h-sm">{L('تتبّع طلبك', 'Track your order')}</h2>
      <p className="muted">{L('ضاع الرابط؟ اكتب رقم الطلب ورقم هاتفك.', 'Lost the link? Enter the order number and your phone number.')}</p>
      <label>
        {L('رقم الطلب', 'Order number')}
        <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="WS-1234" dir="ltr" autoComplete="off" required />
      </label>
      <label>
        {L('رقم الهاتف', 'Phone number')}
        <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="09XXXXXXXX" dir="ltr" autoComplete="tel" required />
      </label>
      {error && <p className="site-error" role="alert">{error}</p>}
      <button type="submit" className="site-btn accent" disabled={busy}>
        {busy ? L('جارٍ البحث…', 'Looking…') : L('تتبّع', 'Track')}
      </button>
    </form>
  );
}
