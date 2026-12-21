import Link from 'next/link';
import { formatLyd, Language, PeopleStats, RecentOrder } from '@wasly/shared';
import { makeL } from '@/lib/text';
import { STATUS } from '@/lib/orders';

export function StatsCard({ lang, title, stats, extra, sellerRating }: { lang: Language; title: string; stats: PeopleStats; extra?: [string, string | number][]; /** Drivers: also the sellers' rating of them. */ sellerRating?: boolean }) {
  const L = makeL(lang);
  const rows: [string, string | number][] = [
    [L('طلبات', 'Orders'), stats.orders],
    [L('سُلّمت', 'Delivered'), stats.delivered],
    [L('تعذّر تسليمها', 'Failed'), stats.failed],
    [L('رجعت للتاجر', 'Returned'), stats.returned],
    [L('أُلغيت', 'Cancelled'), stats.cancelled],
    [L('تقييم المستلمين', 'Recipient rating'), stats.rating != null ? `${stats.rating} ★ (${stats.ratings})` : '—'],
    ...(sellerRating ? [[L('تقييم التجار', 'Seller rating'), stats.sellerRating != null ? `${stats.sellerRating} ★ (${stats.sellerRatings})` : '—'] as [string, string]] : []),
    ...(extra ?? []),
  ];
  return (
    <section className="card">
      <h2>{title}</h2>
      <table className="sim-table">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}><td>{k}</td><td className="num">{v}</td></tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export function RecentOrders({ lang, orders, amountLabel }: { lang: Language; orders: RecentOrder[]; amountLabel: string }) {
  const L = makeL(lang);
  const date = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Tripoli' });
  return (
    <section className="card" style={{ padding: 0, overflow: 'auto' }}>
      <h2 style={{ padding: '16px 20px 0' }}>{L('آخر الطلبات', 'Recent orders')}</h2>
      {orders.length === 0 ? (
        <p className="muted" style={{ padding: '0 20px 20px' }}>{L('لا طلبات بعد.', 'No orders yet.')}</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>{L('الطلب', 'Order')}</th>
              <th>{L('الوقت', 'When')}</th>
              <th>{L('المستلم', 'Recipient')}</th>
              <th>{L('الحالة', 'Status')}</th>
              <th className="num">{amountLabel}</th>
              <th>{L('التقييم', 'Rating')}</th>
            </tr>
          </thead>
          <tbody>
            {orders.map((o) => (
              <tr key={o.id}>
                <td><Link href={`/orders/${o.id}`}><bdi dir="ltr"><b>{o.code}</b></bdi></Link></td>
                <td className="muted">{date.format(new Date(o.createdAt))}</td>
                <td>{o.recipientName}</td>
                <td><span className={`status ${STATUS[o.status].tone}`}>{L(STATUS[o.status].ar, STATUS[o.status].en)}</span></td>
                <td className="num">{formatLyd(o.amount)}</td>
                <td>{o.ratingStars ? `${o.ratingStars} ★` : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
