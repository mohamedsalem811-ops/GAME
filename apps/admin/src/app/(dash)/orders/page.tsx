import Link from 'next/link';
import { formatLibyanPhone, formatLyd, HANDLING_LABELS, HANDLING_OPTIONS, ORDER_STATUSES } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import { AdminOrder, STATUS } from '@/lib/orders';
import { backendFetch } from '@/lib/session';
import { makeL, VEHICLE_LABEL } from '@/lib/text';
import '../studio.css';

export default async function OrdersPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string; handling?: string; before?: string }> }) {
  const { lang } = await getT();
  const L = makeL(lang);
  const sp = await searchParams;
  const qs = new URLSearchParams();
  if (sp.q) qs.set('q', sp.q);
  if (sp.status) qs.set('status', sp.status);
  if (sp.handling) qs.set('handling', sp.handling);
  if (sp.before) qs.set('before', sp.before);
  const res = await backendFetch(`/admin/orders?${qs}`);
  const data: { orders: AdminOrder[]; next: string | null } = res.ok ? await res.json() : { orders: [], next: null };
  const zone = (z: { nameAr: string; nameEn: string } | null) => (z ? (lang === 'ar' ? z.nameAr : z.nameEn) : '—');
  const date = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Tripoli' });

  return (
    <div className="studio">
      <header className="studio-head">
        <h1>{L('الطلبات', 'Orders')}</h1>
        <form className="grid-head" style={{ margin: 0 }}>
          <input name="q" defaultValue={sp.q} placeholder={L('رقم الطلب أو هاتف أو اسم المستلم', 'Order code, phone or recipient name')} style={{ minWidth: 280 }} />
          <select name="status" defaultValue={sp.status ?? ''}>
            <option value="">{L('كل الحالات', 'All statuses')}</option>
            {ORDER_STATUSES.map((s) => <option key={s} value={s}>{L(STATUS[s].ar, STATUS[s].en)}</option>)}
          </select>
          <select name="handling" defaultValue={sp.handling ?? ''} aria-label={L('تعليمات المتجر', 'Shop handling')}>
            <option value="">{L('كل التعليمات', 'Any handling')}</option>
            {HANDLING_OPTIONS.map((h) => <option key={h} value={h}>{HANDLING_LABELS[h].icon} {HANDLING_LABELS[h][lang]}</option>)}
          </select>
          <button type="submit">{L('بحث', 'Search')}</button>
        </form>
      </header>
      <section className="card" style={{ padding: 0, overflow: 'auto' }}>
        {!res.ok ? (
          <p className="error" style={{ padding: 20 }}>{L('تعذّر تحميل الطلبات.', 'Could not load orders.')}</p>
        ) : data.orders.length === 0 ? (
          <p className="muted" style={{ padding: 20 }}>{L('لا توجد طلبات بعد.', 'No orders yet.')}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{L('الطلب', 'Order')}</th>
                <th>{L('الوقت', 'Time')}</th>
                <th>{L('التاجر', 'Seller')}</th>
                <th>{L('المستلم', 'Recipient')}</th>
                <th>{L('من ← إلى', 'From → To')}</th>
                <th>{L('المركبة', 'Vehicle')}</th>
                <th>{L('التوصيل', 'Delivery')}</th>
                <th>{L('يدفع المستلم', 'Recipient pays')}</th>
                <th>{L('الحالة', 'Status')}</th>
              </tr>
            </thead>
            <tbody>
              {data.orders.map((o) => (
                <tr key={o.id}>
                  <td>
                    <Link href={`/orders/${o.id}`} className="ltr"><b>{o.code}</b></Link>
                    {!!o.handling?.length && <div className="small" title={o.handling.map((h) => HANDLING_LABELS[h][lang]).join('، ')}>{o.handling.map((h) => HANDLING_LABELS[h].icon).join(' ')}</div>}
                  </td>
                  <td className="muted">{date.format(new Date(o.createdAt))}</td>
                  <td>{o.seller ? <Link href={`/sellers/${o.sellerId}`}>{o.seller.shopName ?? o.seller.name ?? <bdi dir="ltr">{formatLibyanPhone(o.seller.phone)}</bdi>}</Link> : '—'}</td>
                  <td>{o.recipient.name}<div className="muted small"><bdi dir="ltr">{formatLibyanPhone(o.recipient.phone)}</bdi></div></td>
                  <td>{zone(o.pickup.zone)} ← {o.drop.zone ? zone(o.drop.zone) : <span className="muted">{o.drop.area ?? L('بانتظار الموقع', 'awaiting pin')}</span>}</td>
                  <td>{L(...VEHICLE_LABEL[o.vehicle])}</td>
                  <td className="ltr">{o.quote ? formatLyd(o.quote.delivery) : '—'}</td>
                  <td className="ltr">{o.quote ? formatLyd(o.quote.recipientPays) : '—'}</td>
                  <td>
                    <span className={`status ${STATUS[o.status].tone}`}>{L(STATUS[o.status].ar, STATUS[o.status].en)}</span>
                    {o.status === 'pending' && o.noDriverAt && <div><span className="badge" title={L('لا سائق بعد', 'No driver yet')}>!</span> <span className="small bad-text">{L('لا سائق بعد', 'No driver yet')}</span></div>}
                    {o.driver && <div className="muted small">{o.driver.name}</div>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {data.next && (
        <Link href={`/orders?${new URLSearchParams({ ...(sp.q ? { q: sp.q } : {}), ...(sp.status ? { status: sp.status } : {}), ...(sp.handling ? { handling: sp.handling } : {}), before: data.next })}`}>
          {L('الأقدم ←', 'Older →')}
        </Link>
      )}
    </div>
  );
}
