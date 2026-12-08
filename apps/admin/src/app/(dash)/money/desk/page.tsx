import Link from 'next/link';
import { redirect } from 'next/navigation';
import { CashDesk } from '@/components/money/cash-desk';
import { getT } from '@/lib/i18n';
import { currentUser } from '@/lib/session';
import { makeL } from '@/lib/text';
import { MONEY_ROLES } from '@/lib/money';
import '../../studio.css';

export default async function DeskPage({ searchParams }: { searchParams: Promise<{ driver?: string }> }) {
  const { lang } = await getT();
  const L = makeL(lang);
  const me = (await currentUser())!;
  if (!MONEY_ROLES.includes(me.role)) redirect('/');
  const { driver } = await searchParams;
  return (
    <div className="studio">
      <Link href="/money">{L('→ المال', '← Money')}</Link>
      <CashDesk lang={lang} initialDriver={driver && /^[0-9a-f-]{36}$/i.test(driver) ? driver : null} canAdjust={me.role === 'super_admin'} />
    </div>
  );
}
