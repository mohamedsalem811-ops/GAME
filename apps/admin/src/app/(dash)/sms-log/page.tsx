import '../studio.css';
import { redirect } from 'next/navigation';
import { formatLibyanPhone } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { LoginSmsSwitch } from '@/components/login-sms-switch';
import { StoreReviewForm } from '@/components/store-review-form';

interface SmsEntry { phone: string; message: string; at: string }

export default async function SmsLogPage() {
  const me = (await currentUser())!;
  if (me.role !== 'super_admin') redirect('/');
  const { lang, t } = await getT();
  const res = await backendFetch('/admin/dev/sms-log');
  const entries: SmsEntry[] = res.ok ? await res.json() : [];
  return (
    <>
    <LoginSmsSwitch lang={lang} />
    <StoreReviewForm lang={lang} />
    <section className="card">
      <h1>{t('sms.title')}</h1>
      <p className="muted">{t('sms.note')}</p>
      {entries.length === 0 ? (
        <p>{t('sms.empty')}</p>
      ) : (
        <table>
          <thead><tr><th>{t('sms.time')}</th><th>{t('staff.phone')}</th><th>{t('sms.message')}</th></tr></thead>
          <tbody>
            {entries.map((e, i) => (
              <tr key={i}>
                <td>{new Date(e.at).toLocaleString(lang === 'ar' ? 'ar-LY' : 'en-GB')}</td>
                <td className="ltr">{formatLibyanPhone(e.phone)}</td>
                <td style={{ whiteSpace: 'pre-line' }}>{e.message}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
    </>
  );
}
