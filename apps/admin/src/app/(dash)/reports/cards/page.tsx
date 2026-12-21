import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CardGallery, cardPath, cardTitle, CardView, monthName, monthSchema, shiftMonth } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { makeL } from '@/lib/text';
import { minutesText, REPORT_ROLES, tripoliDay } from '@/lib/reports';
import '../../studio.css';

/** The month's top shops, for rewards, and every card shops and drivers earned in it. */
export default async function CardsPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const user = await currentUser();
  if (!user || !REPORT_ROLES.includes(user.role)) redirect('/');
  const { lang } = await getT();
  const L = makeL(lang);
  const current = tripoliDay(new Date()).slice(0, 7);
  const asked = monthSchema.safeParse((await searchParams).month);
  const month = asked.success && asked.data <= current ? asked.data : shiftMonth(current, -1);
  const res = await backendFetch(`/admin/reports/cards?month=${month}`);
  const g: CardGallery | null = res.ok ? await res.json() : null;

  const picture = (c: Pick<CardView, 'kind' | 'token'>, title: string, sub: string | null) => (
    <figure key={c.token}>
      <a href={`${g!.cardBase}${cardPath(c)}`} target="_blank" rel="noreferrer">
        <img src={`${g!.cardBase}${cardPath(c)}/card?size=post`} alt={[title, sub].filter(Boolean).join('، ')} loading="lazy" width={440} height={440} />
      </a>
      <figcaption>
        <b>{sub ?? L('بدون اسم', 'No name')}</b>
        <br />
        <span className="muted small">{title}</span>
      </figcaption>
    </figure>
  );

  return (
    <div className="studio">
      <header className="studio-head">
        <div>
          <h1>{L('بطاقات الشهر', 'Month cards')}</h1>
          <p className="muted">{monthName(month, lang)}</p>
        </div>
        <nav className="seg" aria-label={L('الشهر', 'Month')}>
          <Link href={`/reports/cards?month=${shiftMonth(month, -1)}`}>{monthName(shiftMonth(month, -1), lang)}</Link>
          {month < current && <Link href={`/reports/cards?month=${shiftMonth(month, 1)}`}>{monthName(shiftMonth(month, 1), lang)}</Link>}
          <Link href="/reports">{L('التقارير', 'Reports')}</Link>
        </nav>
      </header>
      {!g ? (
        <p className="error">{L('تعذّر تحميل البطاقات.', 'Could not load the cards.')}</p>
      ) : (
        <>
          <section className="card">
            <h2>{L('أفضل المتاجر', 'Top shops')}</h2>
            <p className="muted small">
              {L(
                'المتاجر التي بلغت أقل عدد للبطاقة. «في الموعد»: قبل نهاية وقت الزبون، أو خلال هدف مدة التوصيل في صفحة التجربة.',
                'Shops that reached the card minimum. “On time”: before the customer’s window ended, or within the delivery target on the Pilot page.',
              )}
            </p>
            {g.shops.length === 0 ? (
              <p className="muted">{L('لا متجر بلغ العدد في هذا الشهر.', 'No shop reached the minimum this month.')}</p>
            ) : (
              <div className="table-scroll">
                <table className="sim-table">
                  <thead>
                    <tr>
                      <th>{L('المتجر', 'Shop')}</th>
                      <th className="num">{L('توصيلات', 'Deliveries')}</th>
                      <th className="num">{L('عن الشهر السابق', 'From last month')}</th>
                      <th className="num">{L('في الموعد', 'On time')}</th>
                      <th className="num">{L('المتوسط', 'Average')}</th>
                      <th className="num">{L('التقييم', 'Rating')}</th>
                      <th>{L('أكثر المناطق', 'Top areas')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {g.shops.map((s) => (
                      <tr key={s.id}>
                        <td><Link href={`/sellers/${s.id}`}>{s.name ?? L('بدون اسم', 'No name')}</Link></td>
                        <td className="num">{s.month.deliveries}</td>
                        <td className="num">{s.month.change === null ? '—' : `${s.month.change > 0 ? '+' : ''}${s.month.change}%`}</td>
                        <td className="num">{s.month.onTime === null ? '—' : `${s.month.onTime}%`}</td>
                        <td className="num">{minutesText(s.month.minutes, L)}</td>
                        <td className="num">{s.month.stars === null ? '—' : `★ ${s.month.stars}`}</td>
                        <td>{s.month.areas.map((a) => (lang === 'ar' ? a.nameAr : a.nameEn)).join(L('، ', ', '))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section className="card">
            <h2>{L('بطاقات المتاجر', 'Shop cards')}</h2>
            {g.shops.some((s) => s.token) ? (
              <div className="card-grid">
                {g.shops.filter((s) => s.token).map((s) => picture({ kind: 'shop_month', token: s.token! }, L(`بطاقة ${monthName(month, 'ar')}`, `${monthName(month, 'en')} card`), s.name))}
              </div>
            ) : (
              <p className="muted">{L('البطاقات تُصنع في أول الشهر التالي، الساعة 10، للمتاجر المفتوح لها «بطاقة المحل الشهرية» في الإعدادات.', 'Cards are made on the 1st of the next month at 10:00, for shops with “Shop monthly card” switched on in Settings.')}</p>
            )}
          </section>
          <section className="card">
            <h2>{L('بطاقات الإنجاز', 'Milestone cards')}</h2>
            {g.milestones.length ? (
              <div className="card-grid">
                {g.milestones.map((m) => picture(m.card, `${m.role === 'driver' ? L('سائق', 'Driver') : L('متجر', 'Shop')} · ${cardTitle(m.card, lang)}`, m.name))}
              </div>
            ) : (
              <p className="muted">{L('لا إنجازات في هذا الشهر.', 'No milestones this month.')}</p>
            )}
          </section>
        </>
      )}
    </div>
  );
}
