import { redirect } from 'next/navigation';
import { MoneyBoard } from '@/components/money/money-board';
import { getT } from '@/lib/i18n';
import { currentUser } from '@/lib/session';
import { MONEY_ROLES } from '@/lib/money';
import '../studio.css';

export default async function MoneyPage() {
  const { lang } = await getT();
  const me = (await currentUser())!;
  if (!MONEY_ROLES.includes(me.role)) redirect('/');
  return (
    <div className="studio">
      <MoneyBoard lang={lang} />
    </div>
  );
}
