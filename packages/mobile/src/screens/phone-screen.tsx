import { useState } from 'react';
import { router } from 'expo-router';
import { errorMessage, normalizeLibyanPhone } from '@wasly/shared';
import { useAuth } from '../auth';
import { useI18n } from '../i18n';
import { Brand, Button, ErrorText, Field, Screen, Title } from '../components/ui';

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
      <Button variant="link" title={t('lang.switch')} onPress={() => setLanguage(lang === 'ar' ? 'en' : 'ar')} />
    </Screen>
  );
}
