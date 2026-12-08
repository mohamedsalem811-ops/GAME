import '../studio.css';
import { redirect } from 'next/navigation';
import type { PilotView } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { MANAGE_ROLES } from '@/lib/people';
import { PilotBoard } from '@/components/pilot-board';

/** The pilot's scorecard: the plan's targets, week by week. */
export default async function PilotPage() {
  const me = (await currentUser())!;
  if (!MANAGE_ROLES.includes(me.role)) redirect('/');
  const { lang } = await getT();
  const res = await backendFetch('/admin/pilot?weeks=8');
  if (!res.ok) throw new Error(`pilot ${res.status}`);
  const view: PilotView = await res.json();
  return <PilotBoard lang={lang} initial={view} canEdit={me.role === 'super_admin'} />;
}
