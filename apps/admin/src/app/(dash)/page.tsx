import Link from 'next/link';
import { formatLibyanPhone, formatLyd, MessageKey, ReportView, SupportCounts, TowerView, WithdrawalView } from '@wasly/shared';
import { AutoRefresh } from '@/components/auto-refresh';
import { TOWER_ROLES } from '@/lib/tower';
import { SUPPORT_ROLES } from '@/lib/support';
import { MONEY_ROLES } from '@/lib/money';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { makeL } from '@/lib/text';
import { minutesText, REPORT_ROLES, tripoliDay } from '@/lib/reports';
import './studio.css';

export default async function OverviewPage() {
  const { t, lang } = await getT();
  const L = makeL(lang);
  const user = (await currentUser())!;
  const today = tripoliDay(new Date());
  const r: ReportView | null = REPORT_ROLES.includes(user.role)
    ? await backendFetch(`/admin/reports?from=${today}&to=${today}`).then((x) => (x.ok ? x.json() : null), () => null)
    : null;
  // Right now: what is moving, who is free, what needs someone. Each part only for the roles that see it.
  const json = <T,>(path: string): Promise<T | null> => backendFetch(path).then((x) => (x.ok ? x.json() : null), () => null);
  const [tower, withdrawals, support] = await Promise.all([
    TOWER_ROLES.includes(user.role) ? json<TowerView>('/admin/tower') : null,
    MONEY_ROLES.includes(user.role) ? json<WithdrawalView[]>('/admin/money/withdrawals') : null,
    SUPPORT_ROLES.includes(user.role) ? json<SupportCounts>('/admin/support/counts') : null,
  ]);
  const urgent = tower?.alerts.filter((a) => a.severity === 'urgent').length ?? 0;
  const ready = withdrawals?.filter((w) => w.status === 'ready').length ?? 0;
  const hasNow = !!(tower || withdrawals || support);
  return (
    <div className="studio">
      <header className="studio-head">
        <div>
          <h1>{user.name ? L(`مرحبًا، ${user.name}`, `Hello, ${user.name}`) : t('dash.overview.title')}</h1>
          <p className="muted">
            {t(`role.${user.role}` as MessageKey)} · <bdi dir="ltr">{formatLibyanPhone(user.phone)}</bdi>
          </p>
        </div>
      </header>
      <nav className="quick-links" aria-label={L('اختصارات', 'Shortcuts')}>
        {TOWER_ROLES.includes(user.role) && <Link className="button-link" href="/tower">{L('برج المراقبة', 'Control tower')}</Link>}
        <Link className="button-link" href="/orders">{L('الطلبات', 'Orders')}</Link>
        {SUPPORT_ROLES.includes(user.role) && <Link className="button-link" href="/support">{L('الدعم', 'Support')}</Link>}
        {MONEY_ROLES.includes(user.role) && <Link className="button-link" href="/money/desk">{L('خزينة النقد', 'Cash desk')}</Link>}
      </nav>
      {hasNow && (
        <section className="card" aria-live="polite">
          <AutoRefresh seconds={30} />
          <div className="grid-head">
            <h2 style={{ margin: 0 }}>{L('الآن', 'Right now')}</h2>
            {tower && <Link href="/tower">{L('برج المراقبة', 'Control tower')}</Link>}
          </div>
          <div className="money-tiles now-tiles">
            {tower && (
              <>
                <Link className="tile" href="/tower">
                  <p className="muted small">{L('طلبات جارية', 'Orders moving')}</p>
                  <p className="big">{tower.kpis.active}</p>
                  <p className="sub">{L(`${tower.kpis.searching} تبحث عن سائق`, `${tower.kpis.searching} looking for a driver`)}</p>
                </Link>
                <Link className="tile" href="/tower">
                  <p className="muted small">{L('سائقون متصلون', 'Drivers online')}</p>
                  <p className="big">{tower.kpis.onlineDrivers}</p>
                  <p className="sub">{L(`${tower.kpis.freeDrivers} متاحون الآن`, `${tower.kpis.freeDrivers} free now`)}</p>
                </Link>
                <Link className={`tile${urgent ? ' tile-alert' : ''}`} href="/tower">
                  <p className="muted small">{L('تنبيهات', 'Alerts')}</p>
                  <p className="big">{tower.alerts.length}</p>
                  <p className="sub">{L(`${urgent} عاجلة`, `${urgent} urgent`)}</p>
                </Link>
                <Link className="tile" href={MONEY_ROLES.includes(user.role) ? '/money' : '/tower'}>
                  <p className="muted small">{L('نقود مع السائقين', 'Cash with drivers')}</p>
                  <p className="big">{formatLyd(tower.kpis.cashWithDrivers)} <small>{L('د.ل', 'LYD')}</small></p>
                </Link>
              </>
            )}
            {withdrawals && (
              <Link className="tile" href="/money">
                <p className="muted small">{L('سحوبات تنتظر', 'Withdrawals waiting')}</p>
                <p className="big">{withdrawals.length}</p>
                <p className="sub">{L(`${ready} جاهزة للاستلام`, `${ready} ready to collect`)}</p>
              </Link>
            )}
            {support && (
              <Link className={`tile${support.needsReply ? ' tile-alert' : ''}`} href="/support">
                <p className="muted small">{L('الدعم', 'Support')}</p>
                <p className="big">{support.needsReply}</p>
                <p className="sub">{L(`تنتظر ردنا · ${support.claimsPending} مطالبة`, `waiting for us · ${support.claimsPending} claims`)}</p>
              </Link>
            )}
          </div>
        </section>
      )}
      {r && (
        <section className="card">
          <div className="grid-head">
            <h2 style={{ margin: 0 }}>{L('اليوم حتى الآن', 'Today so far')}</h2>
            <Link href="/reports">{L('كل التقارير', 'All reports')}</Link>
          </div>
          <div className="money-tiles">
            <div className="tile">
              <p className="muted small">{L('الطلبات', 'Orders')}</p>
              <p className="big">{r.totals.orders}</p>
              <p className="sub">{L(`${r.totals.open} جارية`, `${r.totals.open} in progress`)}</p>
            </div>
            <div className="tile">
              <p className="muted small">{L('وصلت', 'Delivered')}</p>
              <p className="big">{r.totals.delivered}</p>
              <p className="sub">{L(`${r.totals.cancelled} ملغاة · ${r.totals.failed} لم تصل`, `${r.totals.cancelled} cancelled · ${r.totals.failed} not delivered`)}</p>
            </div>
            <div className="tile">
              <p className="muted small">{L('مدة التوصيل', 'Delivery time')}</p>
              <p className="big">{minutesText(r.times.total, L)}</p>
              <p className="sub">{L('الوسيط', 'Median')}</p>
            </div>
            {r.money && (
              <div className="tile">
                <p className="muted small">{L('دخل وصّلي', "Wasly’s income")}</p>
                <p className="big">{formatLyd(r.money.revenue)} {L('د.ل', 'LYD')}</p>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
