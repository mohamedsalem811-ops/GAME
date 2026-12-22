import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatLibyanPhone, SellerDetail } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import { backendFetch, currentUser } from '@/lib/session';
import { makeL } from '@/lib/text';
import { MANAGE_ROLES, SELLER_TYPE_LABEL } from '@/lib/people';
import { MONEY_ROLES, signed } from '@/lib/money';
import { DealForm } from '@/components/people/deal-form';
import { AccountStatus } from '@/components/people/account-status';
import { StatsCard, RecentOrders } from '@/components/people/stats';
import { DeletionNotice } from '@/components/people/deletion-notice';
import { EnterInvite } from '@/components/people/enter-invite';
import { DeleteAccount } from '@/components/people/delete-account';
import { SellerAddresses } from '@/components/people/seller-addresses';
import '../../studio.css';

export default async function SellerPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { lang } = await getT();
  const L = makeL(lang);
  const me = (await currentUser())!;
  const res = await backendFetch(`/admin/sellers/${id}`);
  if (res.status === 404) notFound();
  if (!res.ok) return <p className="error">{L('تعذّر تحميل التاجر.', 'Could not load the seller.')}</p>;
  const s: SellerDetail = await res.json();
  const canManage = MANAGE_ROLES.includes(me.role);
  const date = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Tripoli' });

  return (
    <div className="studio">
      <Link href="/sellers">{L('→ التجار', '← Sellers')}</Link>
      <header className="studio-head">
        <div>
          <h1>{s.shopName ?? s.name ?? L('تاجر', 'Seller')}</h1>
          <p className="muted">
            {s.shopName && s.name ? `${s.name} · ` : ''}<bdi dir="ltr">{formatLibyanPhone(s.phone)}</bdi>
            {s.sellerType && SELLER_TYPE_LABEL[s.sellerType] ? ` · ${L(...SELLER_TYPE_LABEL[s.sellerType])}` : ''}
            {' · '}{L('منذ', 'since')} {date.format(new Date(s.createdAt))}
          </p>
        </div>
        {s.status === 'suspended' ? <span className="status problem">{L('موقوف', 'Suspended')}</span> : <span className="status done">{L('يعمل', 'Active')}</span>}
      </header>
      {(s.deletionRequestedAt || s.deletedAt) && <DeletionNotice lang={lang} userId={s.id} requestedAt={s.deletionRequestedAt} deletedAt={s.deletedAt} canDelete={false} />}
      {s.status === 'suspended' && !s.deletedAt && (
        <p className="setup-banner" role="status">{L('هذا التاجر موقوف: لا يستطيع الدخول ولا إنشاء طلبات.', 'This seller is suspended: they cannot sign in or create orders.')}{s.suspendedReason ? ` ${L('السبب', 'Reason')}: ${s.suspendedReason}` : ''}</p>
      )}
      <div className="settings-grid">
        <StatsCard lang={lang} title={L('آخر 30 يومًا', 'Last 30 days')} stats={s.last30} />
        <StatsCard lang={lang} title={L('منذ البداية', 'All time')} stats={s.all} />
        {s.balance && (
        <section className="card">
          <h2>{L('الرصيد', 'Balance')}</h2>
          <p>{L('نقدًا', 'Cash')}: <b className="num">{signed(s.balance.cash)}</b> {L('د.ل', 'LYD')}</p>
          <p>{L('تحويل مصرفي', 'Bank')}: <b className="num">{signed(s.balance.bank)}</b> {L('د.ل', 'LYD')}</p>
          <p className="muted small">{L('موجب: لوصّلي أن تدفعه للتاجر. سالب: على التاجر رسوم.', 'Positive: Wasly owes the seller. Negative: the seller owes fees.')}</p>
          {MONEY_ROLES.includes(me.role) && <Link className="button-link" href={`/money/sellers/${s.id}`}>{L('كشف الحساب والدفعات', 'Statement and payouts')}</Link>}
        </section>
        )}
        <section className="card">
          <h2>{L('السعر الخاص', 'Special price')}</h2>
          <DealForm lang={lang} sellerId={s.id} deal={s.deal} canEdit={canManage} />
        </section>
        <section className="card">
          <h2>{L('الحساب', 'Account')}</h2>
          <p className="muted">{L(`${s.addresses} أماكن استلام محفوظة`, `${s.addresses} saved pickup places`)}{s.pageUrl ? <> · <a href={s.pageUrl} target="_blank" rel="noreferrer">{L('صفحته', 'Their page')}</a></> : null}</p>
          {canManage && !s.deletedAt && <AccountStatus lang={lang} path={`/admin/sellers/${s.id}`} status={s.status} />}
          {canManage && !s.deletedAt && <EnterInvite lang={lang} userId={s.id} />}
          {canManage && !s.deletedAt && <DeleteAccount lang={lang} userId={s.id} requested={!!s.deletionRequestedAt} />}
        </section>
      </div>
      <div className="settings-grid" style={{ marginBlockStart: 16 }}>
        <SellerAddresses lang={lang} sellerId={s.id} canEdit={['super_admin', 'admin', 'support'].includes(me.role) && !s.deletedAt} />
      </div>
      <RecentOrders lang={lang} orders={s.recent} amountLabel={L('سعر التوصيل', 'Delivery price')} />
    </div>
  );
}
