import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AuditEntry, formatLibyanPhone, MessageKey } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { makeL } from '@/lib/text';
import { AUDIT_GROUPS, auditLabel, MANAGE_ROLES } from '@/lib/people';
import '../studio.css';

/** Short, readable details: no ids, at most a few fields. */
function details(data: unknown): string {
  if (!data || typeof data !== 'object') return '';
  const parts = Object.entries(data as Record<string, unknown>)
    .filter(([k, v]) => v != null && v !== '' && !/id$/i.test(k) && k !== 'signature')
    .slice(0, 5)
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v).slice(0, 80) : String(v).slice(0, 80)}`);
  return parts.join(' · ');
}

export default async function AuditPage({ searchParams }: { searchParams: Promise<{ action?: string; target?: string; before?: string }> }) {
  const me = await currentUser();
  if (!me || !MANAGE_ROLES.includes(me.role)) redirect('/');
  const { lang, t } = await getT();
  const L = makeL(lang);
  const sp = await searchParams;
  const qs = new URLSearchParams();
  if (sp.action) qs.set('action', sp.action);
  if (sp.target) qs.set('target', sp.target);
  if (sp.before) qs.set('before', sp.before);
  const res = await backendFetch(`/admin/audit?${qs}`);
  const data: { entries: AuditEntry[]; next: string | null } = res.ok ? await res.json() : { entries: [], next: null };
  const date = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: 'Africa/Tripoli' });
  const older = new URLSearchParams(qs);
  if (data.next) older.set('before', data.next);

  return (
    <div className="studio">
      <header className="studio-head">
        <div>
          <h1>{L('سجل العمليات', 'Audit log')}</h1>
          <p className="muted">{L('كل تغيير مهم: من فعله ومتى. لا يُعدّل ولا يُحذف.', 'Every important change: who did it and when. It cannot be edited or deleted.')}</p>
        </div>
        <form className="grid-head" style={{ margin: 0 }}>
          <select name="action" defaultValue={sp.action ?? ''}>
            <option value="">{L('كل العمليات', 'Everything')}</option>
            {AUDIT_GROUPS.map((g) => <option key={g.value} value={g.value}>{L(g.ar, g.en)}</option>)}
          </select>
          <input name="target" defaultValue={sp.target} placeholder={L('رقم طلب أو هاتف', 'Order code or phone')} />
          <button type="submit">{L('عرض', 'Show')}</button>
        </form>
      </header>
      <section className="card" style={{ padding: 0, overflow: 'auto' }}>
        {!res.ok ? (
          <p className="error" style={{ padding: 20 }}>{L('تعذّر تحميل السجل.', 'Could not load the log.')}</p>
        ) : data.entries.length === 0 ? (
          <p className="muted" style={{ padding: 20 }}>{L('لا شيء هنا.', 'Nothing here.')}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{L('الوقت', 'When')}</th>
                <th>{L('من', 'Who')}</th>
                <th>{L('ماذا', 'What')}</th>
                <th>{L('على', 'On')}</th>
                <th>{L('تفاصيل', 'Details')}</th>
              </tr>
            </thead>
            <tbody>
              {data.entries.map((e) => (
                <tr key={e.id}>
                  <td className="muted" style={{ whiteSpace: 'nowrap' }}>{date.format(new Date(e.at))}</td>
                  <td>
                    {e.actor ? (
                      <>
                        {e.actor.name ?? <bdi dir="ltr">{formatLibyanPhone(e.actor.phone)}</bdi>}
                        <div className="muted small">{t(`role.${e.actor.role}` as MessageKey)}</div>
                      </>
                    ) : (
                      <span className="muted">{L('النظام', 'System')}</span>
                    )}
                  </td>
                  <td>{auditLabel(L, e.action)}</td>
                  <td>{e.target ? <Link href={e.target.href}><bdi>{e.target.label}</bdi></Link> : <span className="muted">—</span>}</td>
                  <td className="audit-data" dir="ltr">{details(e.data)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {data.next && <p><Link className="button-link" href={`/audit?${older}`}>{L('أقدم ←', 'Older →')}</Link></p>}
    </div>
  );
}
