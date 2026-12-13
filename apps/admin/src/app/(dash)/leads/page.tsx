import { redirect } from 'next/navigation';
import { LEAD_STATUSES, type LeadStatus, type LeadView } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { makeL } from '@/lib/text';
import { LEAD_ROLES } from '@/lib/leads';
import { LeadsTable } from '@/components/leads-table';
import '../studio.css';

/** "Call me" requests from the website: sellers and drivers who left their number. */
export default async function LeadsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const me = await currentUser();
  if (!me || !LEAD_ROLES.includes(me.role)) redirect('/');
  const { lang } = await getT();
  const L = makeL(lang);
  const sp = await searchParams;
  const status = (LEAD_STATUSES as readonly string[]).includes(sp.status ?? '') ? (sp.status as LeadStatus) : sp.status === 'all' ? null : 'new';
  const res = await backendFetch(`/admin/leads${status ? `?status=${status}` : ''}`);
  const rows: LeadView[] = res.ok ? await res.json() : [];
  return (
    <div className="studio">
      <header className="studio-head">
        <div>
          <h1>{L('طلبات الانضمام', 'Sign-ups')}</h1>
          <p className="muted">{L('من ضغط «اتصلوا بي» في الموقع. اتصل في نفس اليوم، ثم سجّل النتيجة.', 'People who pressed “Call me” on the website. Call the same day, then record how it went.')}</p>
        </div>
        <form className="grid-head" style={{ margin: 0 }}>
          <select name="status" defaultValue={status ?? 'all'}>
            <option value="new">{L('الجديدة', 'New')}</option>
            <option value="called">{L('اتصلنا بهم', 'Called')}</option>
            <option value="joined">{L('انضموا', 'Joined')}</option>
            <option value="not_interested">{L('غير مهتمين', 'Not interested')}</option>
            <option value="all">{L('الكل', 'All')}</option>
          </select>
          <button type="submit">{L('اعرض', 'Show')}</button>
        </form>
      </header>
      {!res.ok ? <p className="error">{L('تعذّر التحميل.', 'Could not load.')}</p> : <LeadsTable lang={lang} rows={rows} />}
    </div>
  );
}
