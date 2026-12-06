import { redirect } from 'next/navigation';
import { LoginForm } from '@/components/login-form';
import { LanguageToggle } from '@/components/session-buttons';
import { getT } from '@/lib/i18n';
import { currentUser } from '@/lib/session';

export default async function LoginPage() {
  if (await currentUser()) redirect('/');
  const { lang, t } = await getT();
  return (
    <main className="auth-wrap">
      <div className="card auth-card">
        <p className="brand">{t('app.admin')}</p>
        <p className="muted">{t('app.tagline')}</p>
        <LoginForm lang={lang} />
        <p><LanguageToggle to={lang === 'ar' ? 'en' : 'ar'} label={t('lang.switch')} /></p>
      </div>
    </main>
  );
}
