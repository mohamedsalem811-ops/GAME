import { useState } from 'react';
import { router } from 'expo-router';
import { errorMessage, normalizeLibyanPhone } from '@wasly/shared';
import { useAuth } from '../auth';
import { useI18n } from '../i18n';

/** Test builds show a way into the step 2 prototypes. */
const SHOW_PROTOTYPES = process.env.EXPO_PUBLIC_SHOW_PROTOTYPES === '1';
import { Linking, View } from 'react-native';
import { Body, Brand, Button, ErrorText, Field, Screen, Title } from '../components/ui';
import { TRACK_URL } from '../seller/data';

export function PhoneScreen() {
  const { app, requestCode } = useAuth();
  const { t, lang, setLanguage } = useI18n();
  const [phone, setPhone] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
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

  return (
    <Screen>
      <Brand title={t(app === 'driver' ? 'app.driver' : 'app.seller')} tagline={t('app.tagline')} />
      <Title>{t('auth.phone.title')}</Title>
      <Field
        label={t('auth.phone.label')}
        value={phone}
        onChangeText={setPhone}
        placeholder={t('auth.phone.placeholder')}
        keyboardType="phone-pad"
        autoComplete="tel"
        textContentType="telephoneNumber"
        onSubmitEditing={submit}
      />
      <ErrorText>{error}</ErrorText>
      <Button title={t('auth.phone.submit')} onPress={submit} busy={busy} />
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
