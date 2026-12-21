'use client';

import { useState } from 'react';
import { errorMessage, Language, PASSWORD_MIN } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

/** Letters and digits without look-alikes (no 0/O, 1/l/I), easy to read out over the phone. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
function generate(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  const s = Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
  return `${s.slice(0, 5)}-${s.slice(5)}`;
}

/**
 * The super admin gives someone a temporary password. It shows once, here only; they use
 * it once and must choose their own. Their other sessions and Face ID keys end.
 */
export function TempPasswordButton({ lang, id }: { lang: Language; id: string }) {
  const L = makeL(lang);
  const [shown, setShown] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run() {
    const password = generate();
    if (password.length < PASSWORD_MIN) return;
    setBusy(true);
    setError(null);
    const r = await api(`/admin/users/${id}/temporary-password`, { method: 'POST', body: JSON.stringify({ password }) });
    setBusy(false);
    if (!r.ok) return setError(errorMessage(lang, r.error));
    setShown(password);
  }

  if (shown) {
    return (
      <span>
        <code dir="ltr" style={{ fontSize: '1.05em', userSelect: 'all' }}>{shown}</code>{' '}
        <span className="hint">{L('أعطه إياها بنفسك. لن تظهر مرة أخرى.', 'Give it to them yourself. It won’t show again.')}</span>{' '}
        <button type="button" className="link" onClick={() => setShown(null)}>{L('تم', 'Done')}</button>
      </span>
    );
  }
  return (
    <span>
      <button type="button" className="ghost" disabled={busy} onClick={run}>{L('كلمة مرور مؤقتة', 'Temporary password')}</button>
      {error && <span className="error small" role="alert"> {error}</span>}
    </span>
  );
}
