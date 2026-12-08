import Link from 'next/link';
import { formatLibyanPhone, SellerRow } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import { backendFetch } from '@/lib/session';
import { makeL } from '@/lib/text';
import { SELLER_TYPE_LABEL } from '@/lib/people';
import { DealBadge } from '@/components/people/deal-form';
import '../studio.css';

export default async function SellersPage({ searchParams }: { searchParams: Promise<{ q?: string; status?: string }> }) {
  const { lang } = await getT();
  const L = makeL(lang);
  const sp = await searchParams;
  const qs = new URLSearchParams();
  if (sp.q) qs.set('q', sp.q);
  if (sp.status === 'active' || sp.status === 'suspended') qs.set('status', sp.status);
  const res = await backendFetch(`/admin/sellers?${qs}`);
  const rows: SellerRow[] = res.ok ? await res.json() : [];
  const date = new Intl.DateTimeFormat(lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', timeZone: 'Africa/Tripoli' });

  return (
    <div className="studio">
      <header className="studio-head">
        <div>
          <h1>{L('التجار', 'Sellers')}</h1>
          <p className="muted">{L('الأنشط أولًا. افتح التاجر لترى طلباته ورصيده وسعره الخاص.', 'Most recent activity first. Open a seller for their orders, balance and special price.')}</p>
        </div>
        <form className="grid-head" style={{ margin: 0 }}>
          <input name="q" defaultValue={sp.q} placeholder={L('اسم المحل أو الاسم أو الهاتف', 'Shop, name or phone')} style={{ minWidth: 240 }} />
          <select name="status" defaultValue={sp.status ?? ''}>
            <option value="">{L('الكل', 'All')}</option>
            <option value="active">{L('يعمل', 'Active')}</option>
            <option value="suspended">{L('موقوف', 'Suspended')}</option>
          </select>
          <button type="submit">{L('بحث', 'Search')}</button>
        </form>
      </header>
      <section className="card" style={{ padding: 0, overflow: 'auto' }}>
        {!res.ok ? (
          <p className="error" style={{ padding: 20 }}>{L('تعذّر تحميل التجار.', 'Could not load sellers.')}</p>
        ) : rows.length === 0 ? (
          <p className="muted" style={{ padding: 20 }}>{sp.q ? L('لا نتائج.', 'Nothing found.') : L('لا يوجد تجار بعد.', 'No sellers yet.')}</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>{L('المحل', 'Shop')}</th>
                <th>{L('الهاتف', 'Phone')}</th>
                <th>{L('النوع', 'Type')}</th>
                <th className="num">{L('طلبات 30 يومًا', 'Orders, 30 days')}</th>
                <th className="num">{L('كل الطلبات', 'All orders')}</th>
                <th>{L('آخر طلب', 'Last order')}</th>
                <th>{L('سعر خاص', 'Special price')}</th>
                <th>{L('الحالة', 'Status')}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id}>
                  <td>
                    <Link href={`/sellers/${s.id}`}><b>{s.shopName ?? s.name ?? L('بدون اسم', 'No name')}</b></Link>
                    {s.shopName && s.name && <div className="muted small">{s.name}</div>}
                  </td>
                  <td><bdi dir="ltr">{formatLibyanPhone(s.phone)}</bdi></td>
                  <td>{s.sellerType && SELLER_TYPE_LABEL[s.sellerType] ? L(...SELLER_TYPE_LABEL[s.sellerType]) : '—'}</td>
                  <td className="num">{s.orders30}</td>
                  <td className="num">{s.orders}</td>
                  <td className="muted">{s.lastOrderAt ? date.format(new Date(s.lastOrderAt)) : '—'}</td>
                  <td><DealBadge lang={lang} deal={s.deal} /></td>
                  <td>{s.status === 'suspended' ? <span className="status problem">{L('موقوف', 'Suspended')}</span> : <span className="status done">{L('يعمل', 'Active')}</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
