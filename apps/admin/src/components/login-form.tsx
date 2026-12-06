'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { errorMessage, formatLibyanPhone, Language, ltrIsolate, normalizeLibyanPhone, translate } from '@wasly/shared';

export function LoginForm({ lang }: { lang: Language }) {
  const t = (key: Parameters<typeof translate>[1], params?: Record<string, string>) => translate(lang, key, params);
  const router = useRouter();
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function post(action: 'request' | 'verify', body: object) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/session/${action}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(errorMessage(lang, data.error));
        return false;
      }
      return true;
    } catch {
      setError(t('error.network'));
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function requestCode(e: React.FormEvent) {
    e.preventDefault();
    if (!normalizeLibyanPhone(phone)) return setError(errorMessage(lang, 'invalid_phone'));
    if (await post('request', { phone })) setStep('code');
  }

  async function verify(e: React.FormEvent) {
    e.preventDefault();
    if (await post('verify', { phone, code })) router.replace('/');
  }

  const e164 = normalizeLibyanPhone(phone);

  return step === 'phone' ? (
    <form onSubmit={requestCode}>
      <h2>{t('auth.phone.title')}</h2>
      <div className="field">
        <label htmlFor="phone">{t('auth.phone.label')}</label>
        <input id="phone" type="tel" autoComplete="tel" placeholder={t('auth.phone.placeholder')} value={phone} onChange={(e) => setPhone(e.target.value)} />
      </div>
      {error && <p className="error">{error}</p>}
      <button type="submit" disabled={busy}>{t('auth.phone.submit')}</button>
    </form>
  ) : (
    <form onSubmit={verify}>
      <h2>{t('auth.code.title')}</h2>
      <p className="muted">{t('auth.code.sentTo', { phone: ltrIsolate(e164 ? formatLibyanPhone(e164) : phone) })}</p>
      <div className="field">
        <label htmlFor="code">{t('auth.code.label')}</label>
        <input id="code" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
      </div>
      {error && <p className="error">{error}</p>}
      <button type="submit" disabled={busy || code.length !== 6}>{t('auth.code.submit')}</button>{' '}
      <button type="button" className="link" onClick={() => { setStep('phone'); setCode(''); setError(null); }}>{t('auth.code.change')}</button>
    </form>
  );
}
