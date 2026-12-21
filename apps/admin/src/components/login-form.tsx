'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { browserSupportsWebAuthn, startAuthentication } from '@simplewebauthn/browser';
import { errorMessage, formatLibyanPhone, Language, ltrIsolate, normalizeLibyanPhone, PublicUser, translate } from '@wasly/shared';
import { makeL } from '@/lib/text';

type Step = 'password' | 'code';

/**
 * Staff sign in with their phone number and password, or with a passkey (Face ID, Touch ID,
 * Windows Hello). An SMS code is only for a first sign-in or a forgotten password; a new
 * password is chosen straight after.
 */
export function LoginForm({ lang }: { lang: Language }) {
  const t = (key: Parameters<typeof translate>[1], params?: Record<string, string>) => translate(lang, key, params);
  const L = makeL(lang);
  const router = useRouter();
  const [step, setStep] = useState<Step>('password');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [passkeys, setPasskeys] = useState(false);

  useEffect(() => setPasskeys(browserSupportsWebAuthn()), []);

  async function post<T = { user?: PublicUser }>(action: string, body: object): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
    try {
      const res = await fetch(`/api/session/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const data = await res.json().catch(() => ({}));
      return res.ok ? { ok: true, data: data as T } : { ok: false, error: data.error ?? 'network' };
    } catch {
      return { ok: false, error: 'network' };
    }
  }

  function enter(user?: PublicUser) {
    router.replace(user && (user.mustChangePassword || !user.hasPassword) ? '/password' : '/');
  }

  async function sendCode(why: string | null) {
    if (!normalizeLibyanPhone(phone)) return setError(errorMessage(lang, 'invalid_phone'));
    setBusy(true);
    setError(null);
    const r = await post('request', { phone });
    setBusy(false);
    if (!r.ok) return setError(errorMessage(lang, r.error));
    setNote(why);
    setStep('code');
  }

  async function signIn(e: React.FormEvent) {
    e.preventDefault();
    if (!normalizeLibyanPhone(phone)) return setError(errorMessage(lang, 'invalid_phone'));
    setBusy(true);
    setError(null);
    const r = await post('login', { phone, password });
    setBusy(false);
    if (r.ok) return enter(r.data.user);
    // No password yet: confirm the number by SMS code, then choose one.
    if (r.error === 'password_not_set') return sendCode(errorMessage(lang, 'password_not_set'));
    setError(errorMessage(lang, r.error));
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const r = await post('verify', { phone, code });
    setBusy(false);
    if (!r.ok) return setError(errorMessage(lang, r.error));
    enter(r.data.user);
  }

  async function withPasskey() {
    setBusy(true);
    setError(null);
    try {
      const o = await post<{ challengeId: string; options: Parameters<typeof startAuthentication>[0]['optionsJSON'] }>('passkey-options', {});
      if (!o.ok) return setError(errorMessage(lang, o.error));
      const response = await startAuthentication({ optionsJSON: o.data.options });
      const r = await post('passkey-login', { challengeId: o.data.challengeId, response });
      if (!r.ok) return setError(errorMessage(lang, r.error));
      enter(r.data.user);
    } catch {
      // Cancelled in the browser's own window: nothing to say.
    } finally {
      setBusy(false);
    }
  }

  const e164 = normalizeLibyanPhone(phone);

  if (step === 'code') {
    return (
      <form onSubmit={verify}>
        <h2>{t('auth.code.title')}</h2>
        {note && <p className="muted">{note}</p>}
        <p className="muted">{t('auth.code.sentTo', { phone: ltrIsolate(e164 ? formatLibyanPhone(e164) : phone) })}</p>
        <div className="field">
          <label htmlFor="code">{t('auth.code.label')}</label>
          <input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
        </div>
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={busy || code.length !== 6}>{t('auth.code.submit')}</button>{' '}
        <button type="button" className="link" onClick={() => { setStep('password'); setCode(''); setError(null); setNote(null); }}>{L('رجوع', 'Back')}</button>
      </form>
    );
  }

  return (
    <form onSubmit={signIn}>
      <h2>{L('الدخول', 'Sign in')}</h2>
      <div className="field">
        <label htmlFor="phone">{t('auth.phone.label')}</label>
        <input id="phone" type="tel" autoComplete="username" placeholder={t('auth.phone.placeholder')} value={phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="password">{L('كلمة المرور', 'Password')}</label>
        <input id="password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button type="submit" disabled={busy || !phone || !password}>{L('ادخل', 'Sign in')}</button>
      {passkeys && (
        <p>
          <button type="button" className="ghost" disabled={busy} onClick={withPasskey}>
            {L('ادخل بمفتاح المرور (البصمة أو الوجه)', 'Sign in with a passkey (Face ID, fingerprint)')}
          </button>
        </p>
      )}
      <p>
        <button type="button" className="link" disabled={busy} onClick={() => sendCode(L('سنرسل رمزًا إلى رقمك، ثم تختار كلمة مرور جديدة.', 'We’ll send a code to your number, then you choose a new password.'))}>
          {L('أول مرة، أو نسيت كلمة المرور؟', 'First time, or forgot your password?')}
        </button>
      </p>
    </form>
  );
}
