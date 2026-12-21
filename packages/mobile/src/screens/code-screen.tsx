import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { errorMessage, formatLibyanPhone, ltrIsolate, normalizeLibyanPhone, OTP_LENGTH } from '@wasly/shared';
import { useAuth } from '../auth';
import { useI18n } from '../i18n';
import { Body, Button, ErrorText, Field, Screen, Title } from '../components/ui';

export function CodeScreen() {
  const { pendingPhone, verifyCode, requestCode, resetPhone } = useAuth();
  const { t, lang } = useI18n();
  const [code, setCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!pendingPhone) router.replace('/login');
  }, [pendingPhone]);

  if (!pendingPhone) return null;
  const e164 = normalizeLibyanPhone(pendingPhone);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      await verifyCode(code);
      // A new password comes first (the index route sends there when one is needed).
      router.replace('/');
    } catch (err) {
      setError(errorMessage(lang, (err as Error).message));
    } finally {
      setBusy(false);
    }
  }

  async function resend() {
    setError(null);
    try {
      await requestCode(pendingPhone!);
    } catch (err) {
      setError(errorMessage(lang, (err as Error).message));
    }
  }

  return (
    <Screen>
      <Title>{t('auth.code.title')}</Title>
      <Body muted>{t('auth.code.sentTo', { phone: ltrIsolate(e164 ? formatLibyanPhone(e164) : pendingPhone) })}</Body>
      <Field
        label={t('auth.code.label')}
        value={code}
        onChangeText={(v) => setCode(v.replace(/\D/g, '').slice(0, OTP_LENGTH))}
        keyboardType="number-pad"
        autoComplete="sms-otp"
        textContentType="oneTimeCode"
        maxLength={OTP_LENGTH}
        onSubmitEditing={submit}
      />
      <ErrorText>{error}</ErrorText>
      <Button title={t('auth.code.submit')} onPress={submit} busy={busy} disabled={code.length !== OTP_LENGTH} />
      <Button variant="link" title={t('auth.code.resend')} onPress={resend} />
      <Button variant="link" title={t('auth.code.change')} onPress={() => { resetPhone(); router.replace('/login'); }} />
    </Screen>
  );
}
