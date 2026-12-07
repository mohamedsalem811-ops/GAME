'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { errorMessage, Language } from '@wasly/shared';
import { api, makeL } from '@/lib/text';

/** Super admin only: send login codes by SMS, or show them on this page to save SMS credit. */
export function LoginSmsSwitch({ lang }: { lang: Language }) {
  const L = makeL(lang);
  const router = useRouter();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ enabled: boolean }>('/admin/settings/login-sms').then((r) => r.ok && setEnabled(r.data.enabled));
  }, []);

  // While SMS is off, new codes land here: refresh the list every few seconds.
  useEffect(() => {
    if (enabled !== false) return;
    const timer = setInterval(() => router.refresh(), 5000);
    return () => clearInterval(timer);
  }, [enabled, router]);

  async function change(next: boolean) {
    if (next === false && !confirm(L(
      'إيقاف الرسائل: لن تصل رموز الدخول لأي هاتف، وستظهر هنا فقط. أنت وحدك (المدير العام) تبقى تصلك الرسالة. استخدمه أثناء البناء فقط، لا بعد الإطلاق.',
      'Turn SMS off: login codes reach no phone and appear only here. You alone (the super admin) still get an SMS. Use it while building only, never after launch.',
    ))) return;
    setBusy(true);
    setError(null);
    const res = await api<{ enabled: boolean }>('/admin/settings/login-sms', { method: 'PUT', body: JSON.stringify({ enabled: next }) });
    setBusy(false);
    if (res.ok) setEnabled(res.data.enabled);
    else setError(errorMessage(lang, res.error));
  }

  if (enabled === null) return null;
  return (
    <section className={`card sms-switch ${enabled ? '' : 'off'}`}>
      <div>
        <h2>{enabled ? L('رسائل الدخول: تعمل', 'Login SMS: on') : L('رسائل الدخول: موقوفة', 'Login SMS: off')}</h2>
        <p className="muted">
          {enabled
            ? L('كل رمز دخول يُرسل برسالة SMS ويُخصم من الرصيد.', 'Every login code goes out by SMS and uses credit.')
            : L('لا تُرسل رسائل، فلا يُخصم رصيد. رموز الدخول تظهر في الجدول أدناه وتتحدث وحدها. هاتفك وحده تصله الرسالة.', 'No SMS goes out, so no credit is used. Login codes appear in the table below and update on their own. Only your phone still gets an SMS.')}
        </p>
        {error && <p className="error">{error}</p>}
      </div>
      <button type="button" className={enabled ? 'ghost' : ''} disabled={busy} onClick={() => change(!enabled)}>
        {enabled ? L('أوقف الرسائل', 'Turn SMS off') : L('شغّل الرسائل', 'Turn SMS on')}
      </button>
    </section>
  );
}
