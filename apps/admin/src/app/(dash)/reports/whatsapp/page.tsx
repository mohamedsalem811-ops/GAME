import Link from 'next/link';
import { redirect } from 'next/navigation';
import { monthName, monthSchema, shiftMonth, WHATSAPP_TYPE_LABEL, WhatsappReport, WhatsappType } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { makeL } from '@/lib/text';
import { REPORT_ROLES, tripoliDay } from '@/lib/reports';
import '../../studio.css';

/** What WhatsApp cost this month, and how many messages arrived or went by text instead. */
export default async function WhatsappReportPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  const user = await currentUser();
  if (!user || !REPORT_ROLES.includes(user.role)) redirect('/');
  const { lang } = await getT();
  const L = makeL(lang);
  const current = tripoliDay(new Date()).slice(0, 7);
  const asked = monthSchema.safeParse((await searchParams).month);
  const month = asked.success && asked.data <= current ? asked.data : current;
  const res = await backendFetch(`/admin/reports/whatsapp?month=${month}`);
  const r: WhatsappReport | null = res.ok ? await res.json() : null;
  const label = (t: string) => (t === 'reply' ? L('ردود', 'Replies') : WHATSAPP_TYPE_LABEL[t as WhatsappType] ? L(...WHATSAPP_TYPE_LABEL[t as WhatsappType]) : t);

  return (
    <div className="studio">
      <header className="studio-head">
        <div>
          <h1>{L('واتساب', 'WhatsApp')}</h1>
          <p className="muted">{monthName(month, lang)}</p>
        </div>
        <nav className="seg" aria-label={L('الشهر', 'Month')}>
          <Link href={`/reports/whatsapp?month=${shiftMonth(month, -1)}`}>{monthName(shiftMonth(month, -1), lang)}</Link>
          {month < current && <Link href={`/reports/whatsapp?month=${shiftMonth(month, 1)}`}>{monthName(shiftMonth(month, 1), lang)}</Link>}
          <Link href="/reports">{L('التقارير', 'Reports')}</Link>
        </nav>
      </header>
      {!r ? (
        <p className="error">{L('تعذّر تحميل التقرير.', 'Could not load the report.')}</p>
      ) : (
        <>
          <section className="card">
            <h2>{L('التكلفة', 'Cost')}</h2>
            {r.cost ? (
              <>
                <p style={{ fontSize: 28, fontWeight: 700, margin: 0 }}>
                  <bdi dir="ltr">{r.cost.amount.toFixed(2)} {r.cost.currency ?? ''}</bdi>
                </p>
                <p className="muted small">
                  {L(
                    `من ميتا مباشرة، عن ${r.cost.messages} رسالة. الرقم تقريبي حتى تصدر الفاتورة، ويتحدث كل ساعة.`,
                    `Straight from Meta, for ${r.cost.messages} messages. Approximate until the invoice, and updated every hour.`,
                  )}
                </p>
              </>
            ) : (
              <p className="muted">{L('لا رقم من ميتا بعد. يظهر حين يوصل الحساب ويُرسل أول قالب.', 'No figure from Meta yet. It appears once the account is connected and the first template goes out.')}</p>
            )}
          </section>
          <section className="card">
            <h2>{L('الرسائل', 'Messages')}</h2>
            {r.types.length === 0 ? (
              <p className="muted">{L('لم تُرسل رسائل واتساب في هذا الشهر.', 'No WhatsApp messages this month.')}</p>
            ) : (
              <div className="table-scroll">
                <table className="sim-table">
                  <thead>
                    <tr>
                      <th>{L('النوع', 'Type')}</th>
                      <th className="num">{L('أُرسلت', 'Sent')}</th>
                      <th className="num">{L('وصلت', 'Delivered')}</th>
                      <th className="num">{L('قُرئت', 'Read')}</th>
                      <th className="num">{L('فشلت', 'Failed')}</th>
                      <th className="num">{L('ذهبت نصية بدلًا منها', 'Went by text instead')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.types.map((t) => (
                      <tr key={t.type}>
                        <td>{label(t.type)}</td>
                        <td className="num">{t.sent}</td>
                        <td className="num">{t.delivered}</td>
                        <td className="num">{t.read}</td>
                        <td className="num">{t.failed}</td>
                        <td className="num">{t.texts}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
