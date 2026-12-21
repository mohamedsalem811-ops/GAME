import { useState } from 'react';
import { errorMessage, PASSWORD_MIN } from '@wasly/shared';
import { useAuth } from '../auth';
import { Button, Field, Section, Toggle, Txt } from '../ds';
import { useL } from '../i18n';

/** The person's own sign-in, on their account page: Face ID / fingerprint on this phone, and changing the password. */
export function SignInSettings() {
  const { L, lang } = useL();
  const { biometric, enableBiometric, disableBiometric, setPassword } = useAuth();
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function toggleBio(on: boolean) {
    setBusy(true);
    setMsg(null);
    try {
      if (on) await enableBiometric(L('فعّل الدخول بالبصمة', 'Turn on fingerprint / Face ID sign-in'));
      else await disableBiometric();
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(lang, (err as Error).message) });
    } finally {
      setBusy(false);
    }
  }

  async function change() {
    setMsg(null);
    if (next.length < PASSWORD_MIN) return setMsg({ ok: false, text: errorMessage(lang, 'password_too_short') });
    setBusy(true);
    try {
      await setPassword(next, current);
      setCurrent('');
      setNext('');
      setChanging(false);
      setMsg({ ok: true, text: L('تغيّرت كلمة المرور. خرجت من كل الأجهزة الأخرى.', 'Password changed. You were signed out on every other device.') });
    } catch (err) {
      setMsg({ ok: false, text: errorMessage(lang, (err as Error).message) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title={L('الدخول', 'Sign-in')}>
      {biometric.available ? (
        <Toggle
          label={L('الدخول بالبصمة أو الوجه', 'Sign in with Face ID / fingerprint')}
          detail={L('على هذا الهاتف فقط، بلا كتابة كلمة المرور.', 'On this phone only, without typing the password.')}
          value={!!biometric.mark}
          onChange={(v) => !busy && toggleBio(v)}
        />
      ) : null}
      {changing ? (
        <>
          <Field label={L('كلمة المرور الحالية', 'Current password')} value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" textContentType="password" ltr />
          <Field label={L('كلمة المرور الجديدة', 'New password')} hint={L(`${PASSWORD_MIN} أحرف أو أرقام على الأقل.`, `At least ${PASSWORD_MIN} letters or numbers.`)} value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" textContentType="newPassword" ltr />
          <Button title={L('احفظ', 'Save')} onPress={change} disabled={busy || !current || !next} />
          <Button variant="ghost" title={L('إلغاء', 'Cancel')} onPress={() => setChanging(false)} />
        </>
      ) : (
        <Button variant="secondary" title={L('غيّر كلمة المرور', 'Change password')} onPress={() => setChanging(true)} />
      )}
      {msg ? <Txt tone={msg.ok ? 'success' : 'danger'}>{msg.text}</Txt> : null}
    </Section>
  );
}
