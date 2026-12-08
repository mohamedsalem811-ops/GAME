import Link from 'next/link';
import { formatLibyanPhone, formatLyd, ltrIsolate, MessageKey, ReportView } from '@wasly/shared';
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
      <section className="card">
        <h1>{t('dash.overview.title')}</h1>
        <p>{t('home.loggedInAs', { phone: ltrIsolate(formatLibyanPhone(user.phone)) })}</p>
        <p style={{ margin: 0 }}>{t('home.role', { role: t(`role.${user.role}` as MessageKey) })}</p>
      </section>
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
                <p className="muted small">{L('دخل وصّلي', "Wasly's income")}</p>
                <p className="big">{formatLyd(r.money.revenue)} {L('د.ل', 'LYD')}</p>
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
