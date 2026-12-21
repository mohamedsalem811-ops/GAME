import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getT } from '@/lib/i18n';
import { currentUser } from '@/lib/session';
import { makeL } from '@/lib/text';
import { MONEY_ROLES } from '@/lib/money';
import { BatchDetail } from '@/components/money/bank-payouts';
import '../../../studio.css';

export default async function BatchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { lang } = await getT();
  const L = makeL(lang);
  const me = (await currentUser())!;
  if (!MONEY_ROLES.includes(me.role)) redirect('/');
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  return (
    <div className="studio">
      <Link href="/money/batches">{L('→ الدفعات', '← Batches')}</Link>
      <BatchDetail lang={lang} id={id} canAct={me.role !== 'admin'} />
    </div>
  );
}
