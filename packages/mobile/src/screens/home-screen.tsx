import { router } from 'expo-router';
import { formatLibyanPhone, ltrIsolate, MessageKey } from '@wasly/shared';
import { useAuth } from '../auth';
import { useI18n } from '../i18n';

/** Test builds show a way into the step 2 prototypes. */
const SHOW_PROTOTYPES = process.env.EXPO_PUBLIC_SHOW_PROTOTYPES === '1';
import { Body, Brand, Button, Card, Screen, Title } from '../components/ui';

/** Step 1 home: confirms who is logged in. Orders arrive in step 2. */
export function HomeScreen() {
  const { app, user, logout } = useAuth();
  const { t, lang, setLanguage } = useI18n();
  if (!user) return null;

  return (
    <Screen>
      <Brand title={t(app === 'driver' ? 'app.driver' : 'app.seller')} tagline={t('app.tagline')} />
      <Card>
        <Title>{t('home.welcome')}</Title>
        <Body>{t('home.loggedInAs', { phone: ltrIsolate(formatLibyanPhone(user.phone)) })}</Body>
        <Body>{t('home.role', { role: t(`role.${user.role}` as MessageKey) })}</Body>
        {user.role === 'driver' && user.status === 'pending' ? (
          <Body muted>{t('driver.pending')}</Body>
        ) : (
          <Body muted>{t('home.comingSoon')}</Body>
        )}
      </Card>
      {SHOW_PROTOTYPES ? (
        <Button variant="link" title={lang === 'ar' ? 'النماذج التجريبية (الخطوة 2)' : 'Step 2 prototypes'} onPress={() => router.push('/proto' as never)} />
      ) : null}
      <Button variant="link" title={t('lang.switch')} onPress={() => setLanguage(lang === 'ar' ? 'en' : 'ar')} />
      <Button variant="link" title={t('auth.logout')} onPress={logout} />
    </Screen>
  );
}
