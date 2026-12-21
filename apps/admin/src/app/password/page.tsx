import { redirect } from 'next/navigation';
import { PasswordForm } from '@/components/password-form';
import { LogoutButton } from '@/components/session-buttons';
import { Mark } from '@/components/mark';
import { getT } from '@/lib/i18n';
import { currentUser } from '@/lib/session';
import { makeL } from '@/lib/text';

/** Before anything else: someone without a password of their own chooses one. */
export default async function ChoosePasswordPage() {
  const user = await currentUser();
  if (!user) redirect('/login');
  if (user.hasPassword && !user.mustChangePassword) redirect('/');
  const { lang, t } = await getT();
  const L = makeL(lang);
  return (
    <main className="auth-wrap">
      <div className="card auth-card">
        <p className="brand"><Mark size={36} />{t('app.admin')}</p>
        <h2>{L('اختر كلمة مرور', 'Choose a password')}</h2>
        <p className="muted">
          {user.hasPassword
            ? L('دخلت برمز أو بكلمة مرور مؤقتة. اختر كلمة مرور جديدة خاصة بك.', 'You signed in with a code or a temporary password. Choose a new password of your own.')
            : L('من الآن تدخل برقم هاتفك وكلمة المرور. بعدها يمكنك إضافة مفتاح مرور (البصمة أو الوجه).', 'From now on you sign in with your phone number and password. You can then add a passkey (Face ID or fingerprint).')}
        </p>
        <PasswordForm lang={lang} needCurrent={false} then="home" />
        <p><LogoutButton label={t('auth.logout')} /></p>
      </div>
    </main>
  );
}
