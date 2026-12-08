import Link from 'next/link';
import { formatLibyanPhone, formatLyd, MessageKey, ReportView } from '@wasly/shared';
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
