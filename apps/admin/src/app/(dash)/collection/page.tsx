import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CollectionCaseRow, CollectionSettings, formatLibyanPhone, formatLyd } from '@wasly/shared';
import { CollectionSettingsForm } from '@/components/collection-settings';
import { COLLECTION_STATUS_LABEL } from '@/lib/collection';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { makeL } from '@/lib/text';
import '../studio.css';

const TABS = ['open', 'lawyer', 'settled'] as const;
type Tab = (typeof TABS)[number];

/** Drivers who kept the cash they collected past the deadline: the notices, plans and legal action. */
export default async function CollectionPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const me = (await currentUser())!;
  if (!['super_admin', 'admin', 'finance'].includes(me.role)) redirect('/');
  const { lang } = await getT();
  const L = makeL(lang);
  const sp = await searchParams;
  const tab: Tab = TABS.includes(sp.tab as Tab) ? (sp.tab as Tab) : 'open';
  const [res, sres] = await Promise.all([backendFetch('/admin/collection'), backendFetch('/admin/collection/settings')]);
  const all: CollectionCaseRow[] = res.ok ? await res.json() : [];
  const settings: CollectionSettings | null = sres.ok ? await sres.json() : null;
  const rows = all.filter((c) => (tab === 'open' ? ['notices', 'plan', 'ready'].includes(c.status) : c.status === tab));
  const count = (t: Tab) => all.filter((c) => (t === 'open' ? ['notices', 'plan', 'ready'].includes(c.status) : c.status === t)).length;
  const date = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Tripoli' });
  const tabName: Record<Tab, string> = { open: L('مفتوحة', 'Open'), lawyer: L('عند المحامي', 'With the lawyer'), settled: L('سُويت', 'Settled') };

  return (
    <div className="studio">
      <header className="studio-head">
        <div>
          <h1>{L('مبالغ السائقين غير المسددة', 'Unpaid driver cash')}</h1>
          <p className="muted">
            {settings
              ? L(
                  `إذا فاتت مهلة تسليم النقد يتوقف السائق عن الطلبات ويصله التنبيه الأول، ثم الثاني بعد ${settings.gapDays} أيام، ثم الأخير بعد ${settings.gapDays} أيام أخرى ويعطيه ${settings.finalDays} أيام. بعدها يُوقف حسابه وتصبح القضية جاهزة للمحامي. السداد الكامل يغلقها تلقائيًا.`,
                  `When the cash hand-in deadline passes, the driver stops getting orders and receives notice 1, then notice 2 after ${settings.gapDays} days, then the final notice ${settings.gapDays} days later, which gives ${settings.finalDays} days. Then the account is suspended and the case is ready for the lawyer. Paying in full closes it automatically.`,
                )
              : null}
          </p>
        </div>
        <nav className="seg" aria-label={L('حالة القضية', 'Case status')}>
          {TABS.map((t) => (
            <Link key={t} href={`/collection?tab=${t}`} className={t === tab ? 'on' : ''} aria-current={t === tab ? 'page' : undefined}>
              {tabName[t]} ({count(t)})
            </Link>
          ))}
        </nav>
      </header>

      <section className="card" style={{ padding: 0, overflow: 'auto' }}>
        {!res.ok ? (
          <p className="error" style={{ padding: 20 }}>{L('تعذّر تحميل القضايا.', 'Could not load the cases.')}</p>
        ) : rows.length === 0 ? (
          <p className="muted" style={{ padding: 20 }}>{tab === 'open' ? L('لا يوجد سائق متأخر عن تسليم النقد.', 'No driver is late handing in cash.') : L('لا شيء هنا.', 'Nothing here.')}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{L('القضية', 'Case')}</th>
                <th>{L('السائق', 'Driver')}</th>
                <th>{L('الحالة', 'Status')}</th>
                <th className="num">{L('عليه الآن', 'Owes now')}</th>
                <th>{L('التنبيهات', 'Notices')}</th>
                <th>{L('الخطوة التالية', 'Next step')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => {
                const [ar, en, tone] = COLLECTION_STATUS_LABEL[c.status];
                return (
                  <tr key={c.id}>
                    <td><Link href={`/collection/${c.id}`}><b className="ltr">#{c.number}</b></Link><div className="muted small">{L('فُتحت', 'Opened')} {date.format(new Date(c.openedAt))}</div></td>
                    <td>
                      <Link href={`/drivers/${c.driverId}`}>{c.driverName ?? L('بدون اسم', 'No name')}</Link>
                      <div className="muted small"><bdi dir="ltr">{formatLibyanPhone(c.driverPhone)}</bdi></div>
                    </td>
                    <td><span className={`status ${tone}`}>{L(ar, en)}</span></td>
                    <td className="num">
                      {formatLyd(c.owedNow)} {L('د.ل', 'LYD')}
                      {c.owedNow !== c.amountAtOpen && <div className="muted small">{L('عند الفتح', 'At opening')} {formatLyd(c.amountAtOpen)}</div>}
                    </td>
                    <td>{c.noticesSent} / 3{c.lastNoticeAt && <div className="muted small">{L('آخرها', 'Last')} {date.format(new Date(c.lastNoticeAt))}</div>}</td>
                    <td className="muted">
                      {c.status === 'notices' && c.nextAt
                        ? `${c.noticesSent < 3 ? L(`التنبيه ${c.noticesSent + 1}`, `Notice ${c.noticesSent + 1}`) : L('إيقاف وجاهزة للمحامي', 'Suspend, ready for the lawyer')} · ${date.format(new Date(c.nextAt))}`
                        : c.status === 'ready'
                          ? L('أرسلها للمحامي أو سجّل خطة سداد', 'Send to the lawyer or record a payment plan')
                          : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>

      {settings && <CollectionSettingsForm lang={lang} canEdit={me.role === 'super_admin'} initial={settings} />}
    </div>
  );
}
