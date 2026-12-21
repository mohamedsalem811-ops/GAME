import Link from 'next/link';
import { DocumentExpiry, formatLibyanPhone } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import { backendFetch } from '@/lib/session';
import { EXPIRING_DOC_LABEL, expiryText, makeL, VEHICLE_LABEL } from '@/lib/text';
import '../studio.css';

type Row = {
  id: string;
  phone: string;
  name: string | null;
  status: 'pending' | 'active' | 'suspended';
  vehicleType: string | null;
  plate: string | null;
  joinRequestedAt: string | null;
  registeredAt: string | null;
  online: boolean;
  lastLocationAt: string | null;
  createdAt: string;
  contractSigned: boolean;
  expiring: DocumentExpiry[];
};

const TABS = ['pending', 'active', 'suspended'] as const;

export default async function DriversPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { lang } = await getT();
  const L = makeL(lang);
  const sp = await searchParams;
  const status = TABS.includes(sp.status as (typeof TABS)[number]) ? (sp.status as (typeof TABS)[number]) : 'pending';
  const res = await backendFetch(`/admin/drivers?status=${status}`);
  const rows: Row[] = res.ok ? await res.json() : [];
  const date = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Tripoli' });
  const unsigned = status === 'active' ? rows.filter((d) => !d.contractSigned).length : 0;
  const tab = { pending: L('طلبات الانضمام', 'Join requests'), active: L('يعملون', 'Active'), suspended: L('موقوفون', 'Suspended') };

  return (
    <div className="studio">
      <header className="studio-head">
        <div>
          <h1>{L('السائقون', 'Drivers')}</h1>
          <p className="muted">
            {L('يرسل السائق طلبه من التطبيق، ثم يأتي إلى المكتب: نصوّر أوراقه ونكمل بياناته ونفعّل حسابه هنا.', 'A driver sends a request from the app, then comes to the office: photograph their papers, fill in their details and activate them here.')}
          </p>
        </div>
        <nav className="seg" aria-label={L('حالة السائق', 'Driver status')}>
          {TABS.map((s) => (
            <Link key={s} href={`/drivers?status=${s}`} className={s === status ? 'on' : ''} aria-current={s === status ? 'page' : undefined}>
              {tab[s]}
            </Link>
          ))}
        </nav>
      </header>
      {unsigned > 0 && (
        <p className="alert-note" role="status">
          {L(
            `${unsigned} من السائقين لم يوقّعوا العقد الجديد بعد. لن تصلهم طلبات حتى يوقّعوا في المكتب: افتح صفحة السائق واضغط «اعرض العقد على السائق ليوقّعه».`,
            `${unsigned} driver${unsigned === 1 ? '' : 's'} have not signed the new contract yet. They get no orders until they sign at the office: open the driver and press "Show the contract to the driver to sign".`,
          )}
        </p>
      )}
      <section className="card" style={{ padding: 0, overflow: 'auto' }}>
        {!res.ok ? (
          <p className="error" style={{ padding: 20 }}>{L('تعذّر تحميل السائقين.', 'Could not load drivers.')}</p>
        ) : rows.length === 0 ? (
          <p className="muted" style={{ padding: 20 }}>
            {status === 'pending' ? L('لا توجد طلبات انضمام الآن.', 'No join requests right now.') : L('لا أحد هنا بعد.', 'Nobody here yet.')}
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{L('الاسم', 'Name')}</th>
                <th>{L('الهاتف', 'Phone')}</th>
                <th>{L('المركبة', 'Vehicle')}</th>
                <th>{L('اللوحة', 'Plate')}</th>
                <th>{status === 'pending' ? L('أرسل الطلب', 'Requested') : L('سُجّل', 'Registered')}</th>
                {status === 'active' && <th>{L('الآن', 'Now')}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((d) => {
                const when = status === 'pending' ? d.joinRequestedAt : d.registeredAt;
                const v = d.vehicleType ? VEHICLE_LABEL[d.vehicleType] : null;
                return (
                  <tr key={d.id}>
                    <td>
                      <Link href={`/drivers/${d.id}`}><b>{d.name ?? L('بدون اسم', 'No name')}</b></Link>
                      {status !== 'pending' && !d.contractSigned && <div><span className="status waiting">{L('يحتاج العقد الجديد', 'Needs new contract')}</span></div>}
                      {status !== 'pending' &&
                        d.expiring.map((e) => (
                          <div key={e.doc}>
                            <span className={`status ${e.daysLeft < 0 ? 'problem' : 'waiting'}`}>
                              {L(...EXPIRING_DOC_LABEL[e.doc])}: {expiryText(L, e.daysLeft)}
                            </span>
                          </div>
                        ))}
                    </td>
                    <td><bdi dir="ltr">{formatLibyanPhone(d.phone)}</bdi></td>
                    <td>{v ? L(v[0], v[1]) : '—'}</td>
                    <td className="ltr">{d.plate ?? '—'}</td>
                    <td className="muted">{when ? date.format(new Date(when)) : status === 'pending' ? L('لم يرسل بعد', 'Not sent yet') : '—'}</td>
                    {status === 'active' && (
                      <td>
                        {d.online ? <span className="status done">{L('متصل', 'Online')}</span> : <span className="muted">{L('غير متصل', 'Offline')}</span>}
                        {d.online && d.lastLocationAt && <div className="muted small">{L('آخر موقع', 'Last location')} {date.format(new Date(d.lastLocationAt))}</div>}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
