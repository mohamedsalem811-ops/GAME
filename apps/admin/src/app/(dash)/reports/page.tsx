import Link from 'next/link';
import { redirect } from 'next/navigation';
import { formatLibyanPhone, formatLyd, ReportView } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { makeL } from '@/lib/text';
import { minutesText, Preset, PRESET_LABEL, PRESETS, presetRange, REPORT_MONEY_ROLES, REPORT_ROLES } from '@/lib/reports';
import { WeekHeat } from '@/components/reports/week-heat';
import { BarChart } from '@/components/reports/bar-chart';
import '../studio.css';

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export default async function ReportsPage({ searchParams }: { searchParams: Promise<{ range?: string; from?: string; to?: string }> }) {
  const user = await currentUser();
  if (!user || !REPORT_ROLES.includes(user.role)) redirect('/');
  const { lang } = await getT();
  const L = makeL(lang);
  const sp = await searchParams;
  const custom = sp.range === 'custom' && DAY_RE.test(sp.from ?? '') && DAY_RE.test(sp.to ?? '');
  const preset: Preset | 'custom' = custom ? 'custom' : PRESETS.includes(sp.range as Preset) ? (sp.range as Preset) : '7d';
  const { from, to } = custom ? { from: sp.from!, to: sp.to! } : presetRange(preset as Preset);
  const qs = `from=${from}&to=${to}`;
  const res = await backendFetch(`/admin/reports?${qs}`);
  const r: ReportView | null = res.ok ? await res.json() : null;
  const error = res.ok ? null : ((await res.json().catch(() => null))?.error as string | undefined);

  const lyd = (v: number) => `${formatLyd(v)} ${L('د.ل', 'LYD')}`;
  const dayFmt = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const dayName = (d: string) => dayFmt.format(new Date(`${d}T00:00:00Z`));
  const every = r ? Math.ceil(r.days.length / 12) : 1;
  const pct = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);

  return (
    <div className="studio">
      <header className="studio-head">
        <div>
          <h1>{L('التقارير', 'Reports')}</h1>
          <p className="muted">
            {L(
              'الطلبات تُحسب في يوم إنشائها بتوقيت طرابلس، والمال في يوم تسجيله في الدفاتر.',
              'Orders count on the day they were placed (Tripoli time); money on the day it was booked.',
            )}
          </p>
        </div>
        <div className="actions">
          <Link className="link-btn btn-secondary" href="/reports/cards">{L('بطاقات الشهر', 'Month cards')}</Link>
          {REPORT_MONEY_ROLES.includes(user.role) && <Link className="link-btn btn-secondary" href="/reports/invites">{L('الدعوات', 'Invites')}</Link>}
          <Link className="link-btn btn-secondary" href="/reports/whatsapp">{L('واتساب', 'WhatsApp')}</Link>
          <a className="link-btn btn-secondary" href={`/api/backend/admin/reports/orders.csv?${qs}`} download={`wasly-orders-${from}-to-${to}.csv`}>
            {L('نزّل الطلبات (CSV)', 'Download orders (CSV)')}
          </a>
        </div>
      </header>

      <div className="report-filters">
        <nav className="seg" aria-label={L('الفترة', 'Period')}>
          {PRESETS.map((p) => (
            <Link key={p} href={`/reports?range=${p}`} className={preset === p ? 'on' : undefined} aria-current={preset === p ? 'page' : undefined}>
              {L(...PRESET_LABEL[p])}
            </Link>
          ))}
        </nav>
        <form>
          <input type="hidden" name="range" value="custom" />
          <label className="muted small">
            {L('من', 'From')} <input type="date" name="from" defaultValue={from} required />
          </label>
          <label className="muted small">
            {L('إلى', 'To')} <input type="date" name="to" defaultValue={to} required />
          </label>
          <button type="submit" className={preset === 'custom' ? undefined : 'btn-secondary'}>
            {L('اعرض', 'Show')}
          </button>
        </form>
      </div>

      {!r ? (
        <p className="error">
          {error === 'validation_failed' || res.status === 400 ? L('الفترة غير صحيحة: سنة على الأكثر، والبداية قبل النهاية.', 'That period does not work: one year at most, start before end.') : L('تعذّر تحميل التقرير.', 'Could not load the report.')}
        </p>
      ) : (
        <>
          <div className="money-tiles">
            <div className="card tile">
              <p className="muted small">{L('الطلبات', 'Orders')}</p>
              <p className="big">{r.totals.orders}</p>
              <p className="sub">
                {L(`${r.totals.cancelled} ملغاة · ${r.totals.open} جارية`, `${r.totals.cancelled} cancelled · ${r.totals.open} in progress`)}
              </p>
            </div>
            <div className="card tile">
              <p className="muted small">{L('وصلت', 'Delivered')}</p>
              <p className="big">{r.totals.delivered}</p>
              <p className="sub">
                {r.totals.successRate === null ? '—' : L(`${r.totals.successRate}% نجاح · ${r.totals.failed} لم تصل`, `${r.totals.successRate}% success · ${r.totals.failed} not delivered`)}
              </p>
            </div>
            <div className="card tile">
              <p className="muted small">{L('مدة التوصيل', 'Delivery time')}</p>
              <p className="big">{minutesText(r.times.total, L)}</p>
              <p className="sub">{L('الوسيط، من الطلب إلى الوصول', 'Median, order to delivery')}</p>
            </div>
            {r.money && (
              <div className="card tile">
                <p className="muted small">{L('دخل وصّلي', "Wasly’s income")}</p>
                <p className="big">{lyd(r.money.revenue)}</p>
                <p className="sub">{L(`من توصيل بقيمة ${lyd(r.money.deliveryValue)}`, `From ${lyd(r.money.deliveryValue)} of deliveries`)}</p>
              </div>
            )}
            <div className="card tile">
              <p className="muted small">{L('التقييم', 'Rating')}</p>
              <p className="big">{r.totals.rating === null ? '—' : `★ ${r.totals.rating}`}</p>
              <p className="sub">{L(`${r.totals.ratings} تقييم`, `${r.totals.ratings} ratings`)}</p>
            </div>
          </div>

          <div className="report-grid">
            <section className="card">
              <h2>{L('الطلبات في اليوم', 'Orders per day')}</h2>
              <BarChart
                title={L('الطلبات في اليوم', 'Orders per day')}
                tableLabel={L('اعرض الأرقام', 'Show the numbers')}
                valueLabel={L('طلبات', 'Orders')}
                bars={r.days.map((d, i) => ({
                  key: d.date,
                  tick: i % every === 0 ? dayName(d.date) : '',
                  label: `${dayName(d.date)} · ${L(`${d.delivered} وصلت، ${d.cancelled} ملغاة`, `${d.delivered} delivered, ${d.cancelled} cancelled`)}`,
                  value: d.orders,
                  display: String(d.orders),
                }))}
              />
            </section>
            {r.money && (
              <section className="card">
                <h2>{L('دخل وصّلي في اليوم', "Wasly’s income per day")}</h2>
                <BarChart
                  title={L('دخل وصّلي في اليوم', "Wasly’s income per day")}
                  tableLabel={L('اعرض الأرقام', 'Show the numbers')}
                  valueLabel={L('د.ل', 'LYD')}
                  bars={r.days.map((d, i) => ({
                    key: d.date,
                    tick: i % every === 0 ? dayName(d.date) : '',
                    label: dayName(d.date),
                    value: (d.revenue ?? 0) / 1000,
                    display: lyd(d.revenue ?? 0),
                  }))}
                />
              </section>
            )}
            <section className="card">
              <h2>{L('الطلبات حسب الساعة', 'Orders by hour')}</h2>
              <p className="muted small" style={{ marginTop: 0 }}>{L('متى يطلب التجار: لتوزيع السائقين على الساعات.', 'When sellers order: to plan driver shifts.')}</p>
              <BarChart
                title={L('الطلبات حسب الساعة', 'Orders by hour')}
                tableLabel={L('اعرض الأرقام', 'Show the numbers')}
                valueLabel={L('طلبات', 'Orders')}
                height={160}
                bars={r.hours.map((n, h) => ({ key: String(h), tick: h % 3 === 0 ? String(h) : '', label: `${String(h).padStart(2, '0')}:00–${String(h).padStart(2, '0')}:59`, value: n, display: String(n) }))}
              />
            </section>
            <section className="card">
              <h2>{L('سرعة العمل', 'How fast')}</h2>
              <p className="muted small" style={{ marginTop: 0 }}>{L('الوسيط لكل مرحلة.', 'Median for each stage.')}</p>
              <table className="sim-table">
                <tbody>
                  <tr><td>{L('حتى يقبل سائق', 'Until a driver accepts')}</td><td className="num">{minutesText(r.times.toAssign, L)}</td></tr>
                  <tr><td>{L('من القبول حتى الاستلام', 'Accept to pickup')}</td><td className="num">{minutesText(r.times.toPickup, L)}</td></tr>
                  <tr><td>{L('في الطريق إلى المستلم', 'On the road to the recipient')}</td><td className="num">{minutesText(r.times.onTheRoad, L)}</td></tr>
                  <tr><td><b>{L('من الطلب حتى الوصول', 'Order to delivery')}</b></td><td className="num"><b>{minutesText(r.times.total, L)}</b></td></tr>
                </tbody>
              </table>
            </section>
          </div>

          <section className="card">
            <h2>{L('الطلب حسب اليوم والساعة', 'Demand by day and hour')}</h2>
            <p className="muted small" style={{ marginTop: 0 }}>{L('مجموع الطلبات في الفترة: لتوزيع الورديات والتوظيف. الأوضح مع 30 يومًا أو أكثر.', 'All orders in the period: for planning shifts and hiring. Clearest with 30 days or more.')}</p>
            <WeekHeat
              week={r.week}
              days={lang === 'ar' ? ['السبت', 'الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة'] : ['Sat', 'Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri']}
              caption={L('الطلبات حسب اليوم والساعة', 'Orders by day and hour')}
            />
            <h3>{L('أُلغيت لأن سائقًا لم يأتِ', 'Cancelled because no driver came')}</h3>
            {r.noDriver.length === 0 ? (
              <p className="muted">{L('لا طلبات أُلغيت لهذا السبب.', 'No orders were cancelled for this.')}</p>
            ) : (
              <table className="sim-table">
                <thead>
                  <tr><th>{L('منطقة الاستلام', 'Pickup zone')}</th><th className="num">{L('الطلبات', 'Orders')}</th></tr>
                </thead>
                <tbody>
                  {r.noDriver.map((z) => (
                    <tr key={z.id ?? 'none'}><td>{z.id ? (lang === 'ar' ? z.nameAr : z.nameEn) : '—'}</td><td className="num">{z.orders}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          {r.money && (
            <section className="card">
              <h2>{L('المال', 'Money')}</h2>
              <table className="sim-table">
                <tbody>
                  <tr><td>{L('قيمة التوصيل للطلبات الواصلة', 'Delivery value of delivered orders')}</td><td className="num">{lyd(r.money.deliveryValue)}</td></tr>
                  <tr><td>{L('ما كسبه السائقون', 'Drivers earned')}</td><td className="num">{lyd(r.money.driverEarnings)}</td></tr>
                  <tr><td>{L('قيمة البضائع المحصّلة للتجار', 'Goods value collected for sellers')}</td><td className="num">{lyd(r.money.goodsValue)}</td></tr>
                  <tr><td>{L('دخل وصّلي من التوصيل', "Wasly’s income from deliveries")}</td><td className="num">{lyd(r.money.revenueDeliveries)}</td></tr>
                  <tr><td>{L('دخل وصّلي من الرسوم (إلغاء، إرجاع، انتظار)', "Wasly’s income from fees (cancel, return, waiting)")}</td><td className="num">{lyd(r.money.revenueFees)}</td></tr>
                  <tr><td>{L('تعويضات دفعتها وصّلي وتسويات', 'Claims Wasly paid and adjustments')}</td><td className="num">{lyd(r.money.revenueOther)}</td></tr>
                  <tr><td><b>{L('صافي دخل وصّلي', "Wasly’s net income")}</b></td><td className="num"><b>{lyd(r.money.revenue)}</b></td></tr>
                  <tr><td className="muted">{L('تعويضات مقبولة (كل الدافعين)', 'Claims approved (all payers)')}</td><td className="num muted">{lyd(r.money.claimsApproved)}</td></tr>
                </tbody>
              </table>
            </section>
          )}

          <div className="report-grid">
            <section className="card" style={{ overflow: 'auto' }}>
              <h2>{L('المناطق (التسليم)', 'Zones (drop-off)')}</h2>
              {r.zones.length === 0 ? (
                <p className="muted">{L('لا طلبات.', 'No orders.')}</p>
              ) : (
                <table className="sim-table">
                  <thead>
                    <tr><th>{L('المنطقة', 'Zone')}</th><th>{L('الطلبات', 'Orders')}</th><th className="num">{L('وصلت', 'Delivered')}</th></tr>
                  </thead>
                  <tbody>
                    {r.zones.map((z) => (
                      <tr key={z.id ?? 'none'}>
                        <td>{z.id ? (lang === 'ar' ? z.nameAr : z.nameEn) : L('بلا منطقة بعد', 'No zone yet')}</td>
                        <td>
                          <span className="share-bar" style={{ width: `${Math.max(2, pct(z.orders, r.zones[0].orders))}px`, maxWidth: 120 }} aria-hidden />
                          {z.orders}
                        </td>
                        <td className="num">{z.delivered}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>

            <section className="card" style={{ overflow: 'auto' }}>
              <h2>{L('أكثر التجار طلبًا', 'Top sellers')}</h2>
              <p className="muted small" style={{ marginTop: 0 }}>
                {L(`${r.totals.activeSellers} تاجر طلب في هذه الفترة، منهم ${r.totals.newSellers} جديد.`, `${r.totals.activeSellers} sellers ordered in this period; ${r.totals.newSellers} new sign-ups.`)}
              </p>
              {r.sellers.length === 0 ? (
                <p className="muted">{L('لا طلبات.', 'No orders.')}</p>
              ) : (
                <table className="sim-table">
                  <thead>
                    <tr>
                      <th>{L('التاجر', 'Seller')}</th>
                      <th className="num">{L('الطلبات', 'Orders')}</th>
                      <th className="num">{L('وصلت', 'Delivered')}</th>
                      {r.money && <th className="num">{L('قيمة التوصيل', 'Delivery value')}</th>}
                    </tr>
                  </thead>
                  <tbody>
                    {r.sellers.map((s) => (
                      <tr key={s.id}>
                        <td><Link href={`/sellers/${s.id}`}>{s.name ?? L('بدون اسم', 'No name')}</Link></td>
                        <td className="num">{s.orders}</td>
                        <td className="num">{s.delivered}</td>
                        {r.money && <td className="num">{lyd(s.deliveryValue)}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </section>
          </div>

          <section className="card" style={{ overflow: 'auto' }}>
            <h2>{L('السائقون', 'Drivers')}</h2>
            <p className="muted small" style={{ marginTop: 0 }}>{L(`${r.totals.activeDrivers} سائق أوصل طلبات في هذه الفترة.`, `${r.totals.activeDrivers} drivers delivered in this period.`)}</p>
            {r.drivers.length === 0 ? (
              <p className="muted">{L('لا توصيلات.', 'No deliveries.')}</p>
            ) : (
              <table className="sim-table">
                <thead>
                  <tr>
                    <th>{L('السائق', 'Driver')}</th>
                    <th className="num">{L('وصلت', 'Delivered')}</th>
                    <th className="num">{L('لم تصل', 'Not delivered')}</th>
                    <th className="num">{L('التقييم', 'Rating')}</th>
                    <th className="num">{L('في الطريق (الوسيط)', 'On the road (median)')}</th>
                    <th className="num" title={L('طلبات فيها خطوات حفظها الهاتف بلا إشارة وأرسلها لاحقًا', 'Orders with steps the phone saved with no signal and sent later')}>{L('أُرسلت لاحقًا', 'Sent later')}</th>
                    {r.money && <th className="num">{L('الأرباح', 'Earnings')}</th>}
                  </tr>
                </thead>
                <tbody>
                  {r.drivers.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <Link href={`/drivers/${d.id}`}>{d.name ?? <bdi dir="ltr">{formatLibyanPhone(d.phone)}</bdi>}</Link>
                      </td>
                      <td className="num">{d.delivered}</td>
                      <td className="num">{d.failed}</td>
                      <td className="num">{d.rating === null ? '—' : `★ ${d.rating}`}</td>
                      <td className="num">{minutesText(d.onTheRoad, L)}</td>
                      <td className="num">{d.sentLater || '—'}</td>
                      {r.money && <td className="num">{lyd(d.earnings)}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section className="card">
            <h2>{L('الدعم', 'Support')}</h2>
            <table className="sim-table">
              <tbody>
                <tr><td>{L('طلبات مساعدة جديدة', 'New help requests')}</td><td className="num">{r.support.opened}</td></tr>
                <tr><td>{L('أُغلقت منها', 'Of those, resolved')}</td><td className="num">{r.support.resolved}</td></tr>
                <tr><td>{L('أول ردّ من الفريق (الوسيط)', 'First reply from the team (median)')}</td><td className="num">{minutesText(r.support.firstReply, L)}</td></tr>
                <tr><td>{L('طلبات تعويض', 'Compensation claims')}</td><td className="num">{r.support.claims}</td></tr>
                {r.money && <tr><td>{L('المقبول منها', 'Approved amount')}</td><td className="num">{lyd(r.support.claimsApproved)}</td></tr>}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}
