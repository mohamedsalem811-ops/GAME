'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { errorMessage, Language, PASSWORD_MIN } from '@wasly/shared';
import { makeL } from '@/lib/text';

/** Choose a password (first time, after a code, after a temporary one) or change it. */
export function PasswordForm({ lang, needCurrent, then }: { lang: Language; needCurrent: boolean; then: 'home' | 'stay' }) {
  const L = makeL(lang);
  const router = useRouter();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setDone(false);
    if (password.length < PASSWORD_MIN) return setError(errorMessage(lang, 'password_too_short'));
    if (password !== again) return setError(L('كلمتا المرور غير متطابقتين.', 'The two passwords don’t match.'));
    setBusy(true);
    const res = await fetch('/api/session/password', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password, ...(needCurrent ? { currentPassword: current } : {}) }),
    }).catch(() => null);
    setBusy(false);
    const data = await res?.json().catch(() => ({}));
    if (!res?.ok) return setError(errorMessage(lang, data?.error ?? 'network'));
    setCurrent('');
    setPassword('');
    setAgain('');
    if (then === 'home') return router.replace('/');
    setDone(true);
    router.refresh();
  }

  return (
    <form onSubmit={save}>
      {needCurrent && (
        <div className="field">
          <label htmlFor="current">{L('كلمة المرور الحالية', 'Current password')}</label>
          <input id="current" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} />
        </div>
      )}
      <div className="field">
        <label htmlFor="new">{L('كلمة المرور الجديدة', 'New password')}</label>
        <input id="new" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        <p className="hint">{L(`${PASSWORD_MIN} أحرف أو أرقام على الأقل. لا تستعملها في مكان آخر.`, `At least ${PASSWORD_MIN} letters or numbers. Don’t use it anywhere else.`)}</p>
      </div>
      <div className="field">
        <label htmlFor="again">{L('أعد كتابتها', 'Type it again')}</label>
        <input id="again" type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {done && <p className="status done">{L('حُفظت. خرجت من كل الأجهزة الأخرى.', 'Saved. You were signed out on every other device.')}</p>}
      <button type="submit" disabled={busy || !password || (needCurrent && !current)}>{L('احفظ كلمة المرور', 'Save password')}</button>
    </form>
  );
}
