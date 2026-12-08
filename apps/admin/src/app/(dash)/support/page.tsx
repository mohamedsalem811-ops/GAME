import Link from 'next/link';
import { redirect } from 'next/navigation';
import { formatLibyanPhone, StaffTicketSummary, SUPPORT_CATEGORY_LABEL, SupportCounts, TICKET_STATUS_STAFF_LABEL, CLAIM_STATUS_LABEL } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { makeL } from '@/lib/text';
import { CLAIM_CLASS, OPENER_LABEL, REPLY_ROLES, STATUS_CLASS, SUPPORT_ROLES } from '@/lib/support';
import { NewTicket } from '@/components/support/new-ticket';
import '../studio.css';

const VIEWS = ['open', 'waiting', 'resolved', 'claims', 'mine'] as const;
type View = (typeof VIEWS)[number];

export default async function SupportPage({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const user = await currentUser();
  if (!user || !SUPPORT_ROLES.includes(user.role)) redirect('/');
  const { lang } = await getT();
  const L = makeL(lang);
  const sp = await searchParams;
  const view: View = VIEWS.includes(sp.view as View) ? (sp.view as View) : 'open';
  const qs = view === 'claims' ? 'claims=1' : view === 'mine' ? 'mine=1' : `status=${view}`;
  const res = await backendFetch(`/admin/support?${qs}`);
  const data: { tickets: StaffTicketSummary[]; counts: SupportCounts } | null = res.ok ? await res.json() : null;
  const when = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Tripoli' });
  const tabs: { v: View; label: string; n?: number }[] = [
    { v: 'open', label: L('مفتوحة', 'Open'), n: data?.counts.open },
    { v: 'waiting', label: L('بانتظار العميل', 'Waiting on customer'), n: data?.counts.waiting },
    { v: 'resolved', label: L('مغلقة', 'Resolved') },
    { v: 'claims', label: L('التعويضات', 'Claims'), n: data?.counts.claimsPending },
    { v: 'mine', label: L('طلباتي', 'Mine') },
  ];

  return (
    <div className="studio">
      <header className="studio-head">
        <div>
          <h1>{L('الدعم', 'Support')}</h1>
          <p className="muted">
            {L(
              'طلبات المساعدة من التجار والسائقين والمستلمين. التي تنتظر ردّنا أولًا، ثم الأقدم.',
              'Help requests from sellers, drivers and recipients. Those waiting on us come first, then the oldest.',
            )}
          </p>
        </div>
        {REPLY_ROLES.includes(user.role) && <NewTicket lang={lang} />}
      </header>

      {data && (
        <div className="money-tiles">
          <div className="card tile">
            <p className="muted small">{L('تنتظر ردّنا', 'Waiting on us')}</p>
            <p className="big">{data.counts.needsReply}</p>
          </div>
          <div className="card tile">
            <p className="muted small">{L('تعويضات للمراجعة', 'Claims to review')}</p>
            <p className="big">{data.counts.claimsPending}</p>
          </div>
        </div>
      )}

      <nav className="seg" aria-label={L('عرض', 'View')}>
        {tabs.map((t) => (
          <Link key={t.v} href={`/support?view=${t.v}`} className={view === t.v ? 'on' : undefined} aria-current={view === t.v ? 'page' : undefined}>
            {t.label}
            {t.n ? ` (${t.n})` : ''}
          </Link>
        ))}
      </nav>

      <section className="card" style={{ padding: 0, overflow: 'auto' }}>
        {!data ? (
          <p className="error" style={{ padding: 20 }}>{L('تعذّر تحميل طلبات الدعم.', 'Could not load support requests.')}</p>
        ) : data.tickets.length === 0 ? (
          <p className="muted" style={{ padding: 20 }}>{L('لا شيء هنا.', 'Nothing here.')}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{L('الرقم', 'No.')}</th>
                <th>{L('من', 'From')}</th>
                <th>{L('الموضوع', 'Subject')}</th>
                <th>{L('الطلب', 'Order')}</th>
                <th>{L('الحالة', 'Status')}</th>
                <th>{L('المسؤول', 'Handled by')}</th>
                <th>{L('آخر رسالة', 'Last message')}</th>
              </tr>
            </thead>
            <tbody>
              {data.tickets.map((t) => (
                <tr key={t.id}>
                  <td>
                    <Link href={`/support/${t.id}`}><b><bdi dir="ltr">{t.code}</bdi></b></Link>
                  </td>
                  <td>
                    {t.opener.name ?? (t.opener.phone ? <bdi dir="ltr">{formatLibyanPhone(t.opener.phone)}</bdi> : '—')}
                    <div className="muted small">{L(...OPENER_LABEL[t.opener.role])}</div>
                  </td>
                  <td style={{ maxWidth: 360 }}>
                    <div className="muted small">{L(...SUPPORT_CATEGORY_LABEL[t.category])}</div>
                    <Link href={`/support/${t.id}`}>{t.subject}</Link>
                  </td>
                  <td>{t.order ? <Link href={`/orders/${t.order.id}`}><bdi dir="ltr">{t.order.code}</bdi></Link> : '—'}</td>
                  <td>
                    {t.awaitingStaff ? (
                      <span className="status problem">{L('ينتظر ردّنا', 'Needs reply')}</span>
                    ) : (
                      <span className={`status ${STATUS_CLASS[t.status]}`}>{L(...TICKET_STATUS_STAFF_LABEL[t.status])}</span>
                    )}
                    {t.claim && (
                      <div style={{ marginTop: 4 }}>
                        <span className={`status ${CLAIM_CLASS[t.claim.status]}`}>
                          {L('تعويض', 'Claim')}: {L(...CLAIM_STATUS_LABEL[t.claim.status])}
                        </span>
                      </div>
                    )}
                  </td>
                  <td>{t.assignee?.name ?? <span className="muted">—</span>}</td>
                  <td className="muted">{when.format(new Date(t.lastMessageAt))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
