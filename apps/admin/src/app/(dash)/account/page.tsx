import type { SignInMethods } from '@wasly/shared';
import { PasswordForm } from '@/components/password-form';
import { PasskeyList } from '@/components/passkey-list';
import { getT } from '@/lib/i18n';
import { backendFetch } from '@/lib/session';
import { makeL } from '@/lib/text';
import '../studio.css';

/** Each person's own sign-in: their password and their passkeys. */
export default async function AccountPage() {
  const { lang } = await getT();
  const L = makeL(lang);
  const res = await backendFetch('/auth/methods');
  const methods: SignInMethods | null = res.ok ? await res.json() : null;
  return (
    <div className="studio">
      <header className="studio-head">
        <div>
          <h1>{L('الدخول والأمان', 'Sign-in & security')}</h1>
          <p className="muted">{L('تدخل برقم هاتفك وكلمة المرور، أو بمفتاح مرور على أجهزتك.', 'You sign in with your phone number and password, or with a passkey on your own devices.')}</p>
        </div>
      </header>
      <section className="card">
        <h2>{L('مفاتيح المرور', 'Passkeys')}</h2>
        <p className="muted">
          {L(
            'مفتاح المرور يدخلك بالبصمة أو بالوجه أو بقفل الجهاز، بلا كلمة مرور. يبقى على جهازك ولا يمكن سرقته برسالة مزيفة. أضفه على كل جهاز تعمل منه.',
            'A passkey signs you in with your fingerprint, face or device lock, without typing the password. It stays on your device and can’t be stolen by a fake message. Add one on each device you work from.',
          )}
        </p>
        {methods ? <PasskeyList lang={lang} keys={methods.passkeys} /> : <p className="error">{L('تعذّر التحميل.', 'Couldn’t load.')}</p>}
      </section>
      <section className="card">
        <h2>{L('تغيير كلمة المرور', 'Change password')}</h2>
        <p className="muted">{L('بعد التغيير تخرج من كل الأجهزة الأخرى.', 'Changing it signs you out on every other device.')}</p>
        <PasswordForm lang={lang} needCurrent then="stay" />
      </section>
    </div>
  );
}
