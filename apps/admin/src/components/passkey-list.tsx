'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { browserSupportsWebAuthn, startRegistration } from '@simplewebauthn/browser';
import { errorMessage, Language, SignInMethods } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

/** The passkeys on this account: add one for this computer or phone, or remove one. */
export function PasskeyList({ lang, keys }: { lang: Language; keys: SignInMethods['passkeys'] }) {
  const L = makeL(lang);
  const router = useRouter();
  const [label, setLabel] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [supported, setSupported] = useState(true);
  useEffect(() => setSupported(browserSupportsWebAuthn()), []);
  const day = (iso: string) => new Date(iso).toLocaleDateString(lang === 'ar' ? 'ar-LY' : 'en-GB', { day: 'numeric', month: 'short', year: 'numeric' });

  async function add() {
    setBusy(true);
    setError(null);
    try {
      const o = await api<Parameters<typeof startRegistration>[0]['optionsJSON']>('/auth/passkey/register/options', { method: 'POST', body: '{}' });
      if (!o.ok) return setError(errorMessage(lang, o.error));
      const response = await startRegistration({ optionsJSON: o.data });
      const name = label.trim() || L('هذا الجهاز', 'This device');
      const r = await api('/auth/passkey/register', { method: 'POST', body: JSON.stringify({ response, label: name }) });
      if (!r.ok) return setError(errorMessage(lang, r.error));
      setLabel('');
      router.refresh();
    } catch {
      setError(errorMessage(lang, 'passkey_failed'));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    const r = await api(`/auth/passkey/${encodeURIComponent(id)}`, { method: 'DELETE' });
    setBusy(false);
    if (!r.ok) return setError(errorMessage(lang, r.error));
    router.refresh();
  }

  return (
    <div>
      {keys.length ? (
        <table>
          <tbody>
            {keys.map((k) => (
              <tr key={k.id}>
                <td>{k.label}</td>
                <td className="muted">{L('أضيف', 'Added')} {day(k.createdAt)}{k.lastUsedAt ? ` · ${L('آخر استعمال', 'last used')} ${day(k.lastUsedAt)}` : ''}</td>
                <td className="actions"><button type="button" className="ghost" disabled={busy} onClick={() => remove(k.id)}>{L('احذف', 'Remove')}</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="muted">{L('لا يوجد مفتاح مرور بعد.', 'No passkeys yet.')}</p>
      )}
      {supported ? (
        <div className="row" style={{ gap: 8, alignItems: 'flex-end', marginTop: 12 }}>
          <div className="field" style={{ margin: 0 }}>
            <label htmlFor="pk-label">{L('اسم الجهاز', 'Device name')}</label>
            <input id="pk-label" placeholder={L('مثلًا: حاسوب المكتب', 'e.g. Office laptop')} value={label} maxLength={60} onChange={(e) => setLabel(e.target.value)} />
          </div>
          <button type="button" disabled={busy} onClick={add}>{L('أضف مفتاح مرور لهذا الجهاز', 'Add a passkey for this device')}</button>
        </div>
      ) : (
        <p className="muted">{L('هذا المتصفح لا يدعم مفاتيح المرور.', 'This browser doesn’t support passkeys.')}</p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </div>
  );
}
