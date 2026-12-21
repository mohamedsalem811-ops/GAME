import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { formatLibyanPhone } from '@wasly/shared';
import { SellerAccount } from '@/components/money/seller-account';
import { SellerBankAccounts } from '@/components/money/bank-payouts';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { makeL } from '@/lib/text';
import { MONEY_ROLES } from '@/lib/money';
import '../../../studio.css';

export default async function SellerMoneyPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { lang } = await getT();
  const L = makeL(lang);
  const me = (await currentUser())!;
  if (!MONEY_ROLES.includes(me.role)) redirect('/');
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const overview = await backendFetch('/admin/money').then((r) => (r.ok ? r.json() : null), () => null);
  const s = overview?.sellers?.find((x: { id: string }) => x.id === id);
  return (
    <div className="studio">
      <Link href="/money">{L('→ المال', '← Money')}</Link>
      <header className="studio-head">
        <h1>{s ? (s.shop ?? s.name ?? '—') : L('حساب التاجر', 'Seller account')}</h1>
        {s && <bdi dir="ltr" className="muted">{formatLibyanPhone(s.phone)}</bdi>}
      </header>
      <SellerBankAccounts lang={lang} sellerId={id} canAct={me.role !== 'admin'} />
      <SellerAccount lang={lang} sellerId={id} canAdjust={me.role === 'super_admin'} />
    </div>
  );
}
