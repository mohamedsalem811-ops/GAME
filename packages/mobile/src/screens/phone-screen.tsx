import { useEffect, useRef, useState } from 'react';
import { router } from 'expo-router';
import { errorMessage, formatLibyanPhone, ltrIsolate, normalizeLibyanPhone } from '@wasly/shared';
import { useAuth } from '../auth';
import { useI18n } from '../i18n';

/** Test builds show a way into the step 2 prototypes. */
const SHOW_PROTOTYPES = process.env.EXPO_PUBLIC_SHOW_PROTOTYPES === '1';
import { Linking, View } from 'react-native';
import { Body, Brand, Button, ErrorText, Field, Screen, Title } from '../components/ui';
import { TRACK_URL } from '../seller/data';

/**
 * Sign in with the phone number and password, or with Face ID / fingerprint once it is
 * turned on. A new number (no password yet) is confirmed by SMS code first; so is a
 * forgotten password, and a new one is chosen straight after.
 */
export function PhoneScreen() {
  const { app, requestCode, loginWithPassword, biometric, loginWithBiometric } = useAuth();
  const { t, lang, setLanguage } = useI18n();
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const bioPrompt = L('ادخل إلى وصّلي', 'Sign in to Wasly');
  const asked = useRef(false);

  async function viaBiometric() {
    setBusy(true);
    setError(null);
    try {
      if (await loginWithBiometric(bioPrompt)) router.replace('/');
    } catch (err) {
      setError(errorMessage(lang, (err as Error).message));
    } finally {
      setBusy(false);
    }
  }

  // Set up on this phone: ask for the fingerprint or face straight away, once.
  useEffect(() => {
    if (biometric.mark && !asked.current) {
      asked.current = true;
      viaBiometric();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [biometric.mark]);

  async function sendCode() {
    if (!normalizeLibyanPhone(phone)) return setError(errorMessage(lang, 'invalid_phone'));
    setBusy(true);
    setError(null);
    try {
      await requestCode(phone);
      router.push('/verify');
    } catch (err) {
      setError(errorMessage(lang, (err as Error).message));
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!normalizeLibyanPhone(phone)) return setError(errorMessage(lang, 'invalid_phone'));
    // No password typed: a first-timer, straight to the SMS code.
    if (!password) return sendCode();
    setBusy(true);
    setError(null);
    try {
      await loginWithPassword(phone, password);
    } catch (err) {
      const code = (err as Error).message;
      setBusy(false);
      if (code === 'password_not_set') return sendCode();
      setError(errorMessage(lang, code));
      return;
    }
    setBusy(false);
    router.replace('/');
  }

  return (
    <Screen>
      <Brand title={t(app === 'driver' ? 'app.driver' : 'app.seller')} tagline={t('app.tagline')} />
      <Title>{L('الدخول', 'Sign in')}</Title>
      {biometric.mark ? (
        <Button
          title={L(`ادخل بالبصمة أو الوجه · ${ltrIsolate(formatLibyanPhone(biometric.mark.phone))}`, `Sign in with Face ID / fingerprint · ${ltrIsolate(formatLibyanPhone(biometric.mark.phone))}`)}
          onPress={viaBiometric}
          busy={busy}
        />
      ) : null}
      <Field
        label={t('auth.phone.label')}
        value={phone}
        onChangeText={setPhone}
        placeholder={t('auth.phone.placeholder')}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="username"
      />
      <Field
        label={L('كلمة المرور', 'Password')}
        value={password}
        onChangeText={setPassword}
        secureTextEntry
        autoComplete="current-password"
        textContentType="password"
        onSubmitEditing={submit}
      />
      <ErrorText>{error}</ErrorText>
      <Button title={L('ادخل', 'Sign in')} onPress={submit} busy={busy} />
      <Body muted>{L('جديد على وصّلي؟ اكتب رقمك واضغط «ادخل» بلا كلمة مرور: نرسل لك رمزًا لتأكيد الرقم.', 'New to Wasly? Type your number and tap “Sign in” with no password: we’ll text you a code to confirm the number.')}</Body>
      <Button variant="link" title={L('نسيت كلمة المرور؟', 'Forgot your password?')} onPress={sendCode} />
      <Body muted>{lang === 'ar' ? 'بالمتابعة توافق على الشروط وسياسة الخصوصية.' : 'By continuing you agree to the terms and the privacy policy.'}</Body>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' }}>
        <Button variant="link" title={lang === 'ar' ? 'الشروط' : 'Terms'} onPress={() => Linking.openURL(`${TRACK_URL}/terms?lang=${lang}`).catch(() => undefined)} />
        <Button variant="link" title={lang === 'ar' ? 'سياسة الخصوصية' : 'Privacy policy'} onPress={() => Linking.openURL(`${TRACK_URL}/privacy?lang=${lang}`).catch(() => undefined)} />
      </View>
      {SHOW_PROTOTYPES ? (
        <Button variant="link" title={lang === 'ar' ? 'النماذج التجريبية (الخطوة 2)' : 'Step 2 prototypes'} onPress={() => router.push('/proto' as never)} />
      ) : null}
      <Button variant="link" title={t('lang.switch')} onPress={() => setLanguage(lang === 'ar' ? 'en' : 'ar')} />
    </Screen>
  );
}
