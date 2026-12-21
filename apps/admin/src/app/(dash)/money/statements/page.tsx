import Link from 'next/link';
import { redirect } from 'next/navigation';
import { getT } from '@/lib/i18n';
import { currentUser } from '@/lib/session';
import { makeL } from '@/lib/text';
import { MONEY_ROLES } from '@/lib/money';
import { StatementsDesk } from '@/components/money/bank-payouts';
import '../../studio.css';

export default async function StatementsPage() {
  const { lang } = await getT();
  const L = makeL(lang);
  const me = (await currentUser())!;
  if (!MONEY_ROLES.includes(me.role)) redirect('/');
  return (
    <div className="studio">
      <Link href="/money">{L('→ المال', '← Money')}</Link>
      <StatementsDesk lang={lang} canAct={me.role !== 'admin'} />
    </div>
  );
}
