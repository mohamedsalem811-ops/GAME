import Link from 'next/link';
import { redirect } from 'next/navigation';
import { formatLibyanPhone, MessageKey } from '@wasly/shared';
import { LanguageToggle, LogoutButton } from '@/components/session-buttons';
import { getT } from '@/lib/i18n';
import { currentUser } from '@/lib/session';
import { Mark } from '@/components/mark';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect('/login');
  const { lang, t } = await getT();
  return (
    <div className="shell">
      <aside className="sidebar">
        <p className="brand"><Mark size={30} onDark />{t('app.seller')}</p>
        <Link href="/">{t('nav.overview')}</Link>
        <Link href="/orders">{lang === 'ar' ? 'الطلبات' : 'Orders'}</Link>
        <Link href="/drivers">{lang === 'ar' ? 'السائقون' : 'Drivers'}</Link>
        <Link href="/pricing">{lang === 'ar' ? 'المناطق والأسعار' : 'Zones and prices'}</Link>
        <Link href="/settings">{lang === 'ar' ? 'الإعدادات' : 'Settings'}</Link>
        <Link href="/staff">{t('nav.staff')}</Link>
        {user.role === 'super_admin' && <Link href="/sms-log">{t('nav.smsLog')}</Link>}
        <div className="spacer" />
        <div>{user.name ?? <bdi dir="ltr">{formatLibyanPhone(user.phone)}</bdi>}</div>
        <div className="muted">{t(`role.${user.role}` as MessageKey)}</div>
        <LanguageToggle to={lang === 'ar' ? 'en' : 'ar'} label={t('lang.switch')} />
        <LogoutButton label={t('auth.logout')} />
      </aside>
      <main className="main">{children}</main>
    </div>
  );
}
