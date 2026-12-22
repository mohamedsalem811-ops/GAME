import Link from 'next/link';
import { redirect } from 'next/navigation';
import type { InviteReport } from '@wasly/shared';
import { InvitesTable } from '@/components/invites-table';
import { getT } from '@/lib/i18n';
import { MANAGE_ROLES } from '@/lib/people';
import { REPORT_MONEY_ROLES } from '@/lib/reports';
import { backendFetch, currentUser } from '@/lib/session';
import { makeL } from '@/lib/text';
import '../../studio.css';

/** Invites: who joined through whom, and what it cost. */
export default async function InvitesPage() {
  const user = await currentUser();
  if (!user || !REPORT_MONEY_ROLES.includes(user.role)) redirect('/');
  const { lang } = await getT();
  const L = makeL(lang);
  const res = await backendFetch('/admin/reports/invites');
  const r: InviteReport | null = res.ok ? await res.json() : null;
  return (
    <div className="studio">
      <header className="studio-head">
        <div>
          <h1>{L('الدعوات', 'Invites')}</h1>
          <p className="muted">{L('كل متجر أو سائق انضم برمز، وما دفعه وصّلي من مكافآت.', 'Every shop or driver who joined with a code, and what Wasly paid in rewards.')}</p>
        </div>
        <div className="actions">
          {user.role !== 'finance' && <Link className="link-btn btn-secondary" href="/settings#invites">{L('إعدادات المكافأة', 'Reward settings')}</Link>}
          <Link className="link-btn btn-secondary" href="/reports">{L('التقارير', 'Reports')}</Link>
        </div>
      </header>
      {r ? <InvitesTable lang={lang} first={r} canAct={MANAGE_ROLES.includes(user.role)} /> : <p className="error">{L('تعذّر تحميل الدعوات.', 'Could not load the invites.')}</p>}
    </div>
  );
}
