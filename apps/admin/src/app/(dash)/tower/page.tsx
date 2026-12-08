import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getT } from '@/lib/i18n';
import { currentUser } from '@/lib/session';
import { makeL } from '@/lib/text';
import { ControlTower } from '@/components/tower/control-tower';
import { ASSIGN_ROLES, TOWER_ROLES } from '@/lib/tower';
import '../studio.css';
import './tower.css';

export const metadata: Metadata = { title: 'برج المراقبة · وصّلي' };

/** The dispatcher's live view: map, order board and the few orders that need a person. */
export default async function TowerPage() {
  const me = await currentUser();
  if (!me || !TOWER_ROLES.includes(me.role)) redirect('/');
  const { lang } = await getT();
  const L = makeL(lang);
  return (
    <div className="studio studio-wide">
      <header className="studio-head">
        <h1>{L('برج المراقبة', 'Control tower')}</h1>
        <p className="muted">{L('اضغط Ctrl+K للبحث عن أي طلب أو تاجر أو سائق.', 'Press Ctrl+K to find any order, seller or driver.')}</p>
      </header>
      <ControlTower lang={lang} canAssign={ASSIGN_ROLES.includes(me.role)} />
    </div>
  );
}
