import { useState } from 'react';
import { router } from 'expo-router';
import { errorMessage, PASSWORD_MIN } from '@wasly/shared';
import { useAuth } from '../auth';
import { useI18n } from '../i18n';
import { Body, Button, ErrorText, Field, Screen, Title } from '../components/ui';

/**
 * Before anything else: someone signed in by SMS code (new number, or forgot the password)
 * or with a temporary password from the office chooses their own. Then Face ID / fingerprint is offered.
 */
export function PasswordScreen() {
  const { user, setPassword, enableBiometric, bioOfferDone, logout } = useAuth();
  const { lang } = useI18n();
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const [password, setPw] = useState('');
  const [again, setAgain] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [offerBio, setOfferBio] = useState(false);

  async function save() {
    setError(null);
    if (password.length < PASSWORD_MIN) return setError(errorMessage(lang, 'password_too_short'));
    if (password !== again) return setError(L('كلمتا المرور غير متطابقتين.', 'The two passwords don’t match.'));
    setBusy(true);
    try {
      if (await setPassword(password)) setOfferBio(true);
      else router.replace('/home');
    } catch (err) {
      setError(errorMessage(lang, (err as Error).message));
    } finally {
      setBusy(false);
    }
  }

  async function turnOnBio() {
    setBusy(true);
    try {
      await enableBiometric(L('فعّل الدخول بالبصمة', 'Turn on fingerprint / Face ID sign-in'));
    } catch {
      // Cancelled or not possible: they can turn it on later from the account page.
    } finally {
      setBusy(false);
      done();
    }
  }

  function done() {
    bioOfferDone();
    // After the guard has opened home.
    setTimeout(() => router.replace('/home'), 0);
  }

  if (offerBio) {
    return (
      <Screen>
        <Title>{L('الدخول بالبصمة أو الوجه؟', 'Sign in with Face ID or fingerprint?')}</Title>
        <Body muted>{L('في المرة القادمة تدخل بلمسة، بلا كتابة كلمة المرور. يبقى المفتاح على هذا الهاتف فقط.', 'Next time you sign in with a touch, without typing the password. The key stays on this phone only.')}</Body>
        <Button title={L('نعم، فعّله', 'Yes, turn it on')} onPress={turnOnBio} busy={busy} />
        <Button variant="link" title={L('ليس الآن', 'Not now')} onPress={done} />
      </Screen>
    );
  }

  return (
    <Screen>
      <Title>{L('اختر كلمة مرور', 'Choose a password')}</Title>
      <Body muted>
        {user?.hasPassword
          ? L('دخلت برمز أو بكلمة مرور مؤقتة. اختر كلمة مرور جديدة خاصة بك.', 'You signed in with a code or a temporary password. Choose a new password of your own.')
          : L('من الآن تدخل برقم هاتفك وكلمة المرور. الرمز بالرسالة لتأكيد الرقم فقط.', 'From now on you sign in with your phone number and password. The SMS code was only to confirm your number.')}
      </Body>
      <Field label={L('كلمة المرور الجديدة', 'New password')} value={password} onChangeText={setPw} secureTextEntry autoComplete="new-password" textContentType="newPassword" />
      <Body muted>{L(`${PASSWORD_MIN} أحرف أو أرقام على الأقل.`, `At least ${PASSWORD_MIN} letters or numbers.`)}</Body>
      <Field label={L('أعد كتابتها', 'Type it again')} value={again} onChangeText={setAgain} secureTextEntry autoComplete="new-password" textContentType="newPassword" onSubmitEditing={save} />
      <ErrorText>{error}</ErrorText>
      <Button title={L('احفظ كلمة المرور', 'Save password')} onPress={save} busy={busy} />
      <Button variant="link" title={L('خروج', 'Sign out')} onPress={() => logout()} />
    </Screen>
  );
}
