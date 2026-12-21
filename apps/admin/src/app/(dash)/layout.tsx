import Link from 'next/link';
import { redirect } from 'next/navigation';
import { formatLibyanPhone, MessageKey } from '@wasly/shared';
import { LanguageToggle, LogoutButton } from '@/components/session-buttons';
import { getT } from '@/lib/i18n';
import { currentUser } from '@/lib/session';
import { Mark } from '@/components/mark';
import { setupStatus } from '@/lib/setup';
import { SearchPalette } from '@/components/search-palette';
import { SidebarNav } from '@/components/sidebar-nav';
import { TOWER_ROLES } from '@/lib/tower';
import { MANAGE_ROLES } from '@/lib/people';
import { SUPPORT_ROLES } from '@/lib/support';
import { REPORT_ROLES } from '@/lib/reports';
import { LEAD_ROLES } from '@/lib/leads';
import { backendFetch } from '@/lib/session';
import type { MonitorView, SupportCounts } from '@wasly/shared';

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await currentUser();
  if (!user) redirect('/login');
  // Everyone has a password of their own before using the dashboard.
  if (!user.hasPassword || user.mustChangePassword) redirect('/password');
  const { lang, t } = await getT();
  const setupLeft = user.role === 'super_admin' ? ((await setupStatus())?.filter((i) => !i.done && i.phase === 'pilot').length ?? 0) : 0;
  const L = (ar: string, en: string) => (lang === 'ar' ? ar : en);
  const support: SupportCounts | null = SUPPORT_ROLES.includes(user.role)
    ? await backendFetch('/admin/support/counts').then((r) => (r.ok ? r.json() : null), () => null)
    : null;
  // The system watch's last run: a red line on every page while something is wrong.
  const watch: MonitorView | null = MANAGE_ROLES.includes(user.role)
    ? await backendFetch('/admin/monitor').then((r) => (r.ok ? r.json() : null), () => null)
    : null;
  const watchBad = watch?.checks.filter((c) => c.state === 'problem') ?? [];
  const watchProblems = watchBad.length;
  const ordersOnly = watchBad.every((c) => c.key === 'orders');
  const moneyRole = ['super_admin', 'admin', 'finance'].includes(user.role);
  // Unpaid-cash cases waiting for the office: the final notice ran out.
  const casesReady: number = moneyRole
    ? await backendFetch('/admin/collection?status=ready').then((r) => (r.ok ? r.json().then((x: unknown[]) => x.length) : 0), () => 0)
    : 0;
  const leadsNew: number = LEAD_ROLES.includes(user.role)
    ? await backendFetch('/admin/leads/count').then((r) => (r.ok ? r.json().then((x: { new: number }) => x.new) : 0), () => 0)
    : 0;
  const supportDue = support ? support.needsReply + (['super_admin', 'admin', 'finance'].includes(user.role) ? support.claimsPending : 0) : 0;
  return (
    <div className="shell">
      <aside className="sidebar">
        <p className="brand"><Mark size={30} onDark />{t('app.seller')}</p>
        <SidebarNav label={L('القائمة', 'Menu')} badge={setupLeft + supportDue + leadsNew}>
        <SearchPalette lang={lang} />
        <Link href="/">{t('nav.overview')}</Link>
        {TOWER_ROLES.includes(user.role) && <Link href="/tower">{L('برج المراقبة', 'Control tower')}</Link>}
        {user.role === 'super_admin' && (
          <Link href="/setup" className="has-badge">
            {L('قائمة التجهيز', 'Setup list')}
            {setupLeft > 0 && <span className="badge" aria-label={L(`${setupLeft} باقية`, `${setupLeft} left`)}>{setupLeft}</span>}
          </Link>
        )}
        {support && (
          <Link href="/support" className="has-badge">
            {L('الدعم', 'Support')}
            {supportDue > 0 && <span className="badge" aria-label={L(`${supportDue} تنتظر`, `${supportDue} waiting`)}>{supportDue}</span>}
          </Link>
        )}
        <Link href="/orders">{lang === 'ar' ? 'الطلبات' : 'Orders'}</Link>
        {moneyRole && <Link href="/money">{L('المال', 'Money')}</Link>}
        {moneyRole && (
          <Link href="/collection" className="has-badge">
            {L('مبالغ السائقين غير المسددة', 'Unpaid driver cash')}
            {casesReady > 0 && <span className="badge" aria-label={L(`${casesReady} جاهزة للإجراء القانوني`, `${casesReady} ready for legal action`)}>{casesReady}</span>}
          </Link>
        )}
        {REPORT_ROLES.includes(user.role) && <Link href="/reports">{L('التقارير', 'Reports')}</Link>}
        {MANAGE_ROLES.includes(user.role) && <Link href="/pilot">{L('أهداف التجربة', 'Pilot targets')}</Link>}
        {LEAD_ROLES.includes(user.role) && (
          <Link href="/leads" className="has-badge">
            {L('طلبات الانضمام', 'Sign-ups')}
            {leadsNew > 0 && <span className="badge" aria-label={L(`${leadsNew} جديدة`, `${leadsNew} new`)}>{leadsNew}</span>}
          </Link>
        )}
        <Link href="/sellers">{L('التجار', 'Sellers')}</Link>
        <Link href="/drivers">{lang === 'ar' ? 'السائقون' : 'Drivers'}</Link>
        <Link href="/pricing">{lang === 'ar' ? 'المناطق والأسعار' : 'Zones and prices'}</Link>
        <Link href="/settings">{lang === 'ar' ? 'الإعدادات' : 'Settings'}</Link>
        {MANAGE_ROLES.includes(user.role) && <Link href="/staff">{t('nav.staff')}</Link>}
        {MANAGE_ROLES.includes(user.role) && <Link href="/audit">{L('سجل العمليات', 'Audit log')}</Link>}
        {MANAGE_ROLES.includes(user.role) && <Link href="/errors">{L('سجل الأخطاء', 'Error log')}</Link>}
        {user.role === 'super_admin' && <Link href="/sms-log">{t('nav.smsLog')}</Link>}
        <div className="spacer" />
        <div>{user.name ?? <bdi dir="ltr">{formatLibyanPhone(user.phone)}</bdi>}</div>
        <div className="muted">{t(`role.${user.role}` as MessageKey)}</div>
        <Link href="/account">{L('الدخول والأمان', 'Sign-in & security')}</Link>
        <LanguageToggle to={lang === 'ar' ? 'en' : 'ar'} label={t('lang.switch')} />
        <LogoutButton label={t('auth.logout')} />
        </SidebarNav>
      </aside>
      <main className="main">
        {watchProblems > 0 && (
          <div className="setup-banner alert-banner" role="alert">
            <span>⚠ {L(`مراقبة النظام: ${watchProblems} مشكلة الآن.`, `System watch: ${watchProblems} problem(s) now.`)}</span>
            {ordersOnly ? <Link href="/tower">{L('افتح برج المراقبة', 'Open the control tower')}</Link> : <Link href="/errors">{L('افتح سجل الأخطاء', 'Open the error log')}</Link>}
          </div>
        )}
        {setupLeft > 0 && (
          <div className="setup-banner" role="status">
            <span>{L(`${setupLeft} بنود في قائمة التجهيز تنتظرك قبل التجربة.`, `${setupLeft} setup items are waiting for you before the pilot.`)}</span>
            <Link href="/setup">{L('افتح قائمة التجهيز', 'Open the setup list')}</Link>
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
