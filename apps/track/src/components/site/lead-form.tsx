'use client';

import { useState } from 'react';

/** "Call me": a seller or a driver leaves a number and the office calls them back. */
export function LeadForm({ ar, inviteCode }: { ar: boolean; inviteCode?: string }) {
  const L = (a: string, e: string) => (ar ? a : e);
  const [kind, setKind] = useState<'seller' | 'driver'>('seller');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [extra, setExtra] = useState('');
  const [trap, setTrap] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setState('busy');
    setError(null);
    const res = await fetch('/api/site/leads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind, name, phone, extra, ...(inviteCode ? { inviteCode } : {}), ...(trap ? { website: trap } : {}) }),
    }).catch(() => null);
    if (res?.ok) return setState('done');
    setState('idle');
    setError(
      !res
        ? L('تعذّر الإرسال. تحقق من الاتصال.', 'Could not send. Check your connection.')
        : res.status === 429
          ? L('محاولات كثيرة. إذا أرسلت من قبل، سنتصل بك قريبًا.', 'Too many tries. If you already sent it, we will call you soon.')
          : L('تأكد من الاسم ورقم هاتف ليبي صحيح.', 'Check your name and a valid Libyan phone number.'),
    );
  }

  if (state === 'done') {
    return (
      <div className="site-card lead-card" role="status">
        <h2 className="h-sm">{L('وصلنا طلبك', 'We got your request')}</h2>
        <p className="muted">{L('فريقنا يتصل بك في نفس اليوم، في أوقات الدوام.', 'Our team calls you the same day, during office hours.')}</p>
      </div>
    );
  }
  return (
    <form className="site-card lead-card" onSubmit={send}>
      <div role="radiogroup" aria-label={L('أنا', 'I am')} className="site-pills wide">
        {(['seller', 'driver'] as const).map((k) => (
          <button key={k} type="button" role="radio" aria-checked={k === kind} className={k === kind ? 'pill on' : 'pill'} onClick={() => setKind(k)}>
            {k === 'seller' ? L('أنا تاجر', 'I sell') : L('أنا سائق', 'I drive')}
          </button>
        ))}
      </div>
      <div className="site-row">
        <label>
          {L('اسمك', 'Your name')}
          <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required minLength={2} maxLength={80} />
        </label>
        <label>
          {L('رقم الهاتف', 'Phone number')}
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" autoComplete="tel" placeholder="09XXXXXXXX" dir="ltr" required />
        </label>
      </div>
      <label>
        {kind === 'seller' ? L('اسم المتجر أو الصفحة', 'Shop or page name') : L('نوع المركبة', 'Vehicle')}
        <input value={extra} onChange={(e) => setExtra(e.target.value)} maxLength={120} />
      </label>
      <label className="trap" aria-hidden="true">
        Website
        <input tabIndex={-1} autoComplete="off" value={trap} onChange={(e) => setTrap(e.target.value)} />
      </label>
      {error && <p className="site-error" role="alert">{error}</p>}
      <button type="submit" className="site-btn accent" disabled={state === 'busy'}>
        {state === 'busy' ? L('جارٍ الإرسال…', 'Sending…') : L('اتصلوا بي', 'Call me')}
      </button>
      <p className="hint">{L('نستعمل رقمك لنتصل بك فقط. ', 'We use your number only to call you. ')}<a href={ar ? '/privacy' : '/privacy?lang=en'}>{L('سياسة الخصوصية', 'Privacy policy')}</a></p>
    </form>
  );
}
