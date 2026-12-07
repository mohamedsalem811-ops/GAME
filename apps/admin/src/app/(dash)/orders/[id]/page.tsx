import Link from 'next/link';
import { notFound } from 'next/navigation';
import { formatLibyanPhone, formatLyd } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import { AdminOrder, PAYMENT_LABEL, SIZE_LABEL, STATUS } from '@/lib/orders';
import { backendFetch } from '@/lib/session';
import { makeL, VEHICLE_LABEL } from '@/lib/text';
import '../../studio.css';

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { lang } = await getT();
  const L = makeL(lang);
  const res = await backendFetch(`/admin/orders/${id}`);
  if (!res.ok) notFound();
  const o: AdminOrder = await res.json();
  const zone = (z: { nameAr: string; nameEn: string } | null) => (z ? (lang === 'ar' ? z.nameAr : z.nameEn) : '—');
  const q = o.quote;
  const money: [string, number | undefined][] = q
    ? [
        [L('سعر التوصيل', 'Delivery price'), q.basePrice],
        ...(q.discount ? ([[L('خصم التاجر', 'Seller discount'), -q.discount]] as [string, number][]) : []),
        [L('رسوم الدفع عند الاستلام', 'Cash-on-delivery fee'), q.codFee],
        [L('يدفع المستلم', 'Recipient pays'), q.recipientPays],
        [L('يحصّل السائق', 'Driver collects'), q.driverCollects],
        [L('حصة السائق', "Driver's share"), q.driverShare],
        [L('يسلّم السائق لوصّلي', 'Driver hands over'), q.driverHandsOver],
        [L('لوصّلي', 'Wasly keeps'), q.platformKeeps],
        [L('للتاجر', 'Seller receives'), q.sellerReceives],
      ]
    : [];
  return (
    <div className="studio">
      <Link href="/orders">{L('→ الطلبات', '← Orders')}</Link>
      <header className="studio-head">
        <h1 className="ltr" style={{ direction: 'ltr' }}>{o.code}</h1>
        <span className={`status ${STATUS[o.status].tone}`}>{L(STATUS[o.status].ar, STATUS[o.status].en)}</span>
      </header>
      {o.noDriverAt && o.status === 'pending' && (
        <p className="setup-banner" role="alert">{L('لم يقبل أي سائق هذا الطلب بعد. اتصل بالسائقين القريبين أو بالتاجر.', 'No driver has accepted this order yet. Call nearby drivers or the seller.')}</p>
      )}
      <div className="settings-grid">
        {o.driver && (
          <section className="card">
            <h2>{L('السائق', 'Driver')}</h2>
            <p><b><Link href={`/drivers/${o.driver.id}`}>{o.driver.name ?? '—'}</Link></b> · <bdi dir="ltr">{formatLibyanPhone(o.driver.phone)}</bdi></p>
            <p className="muted">{o.driver.vehicleType ? L(...VEHICLE_LABEL[o.driver.vehicleType]) : ''}{o.driver.plate ? <> · <bdi dir="ltr">{o.driver.plate}</bdi></> : null}{o.driver.vehicleModel ? ` · ${o.driver.vehicleModel}` : ''}</p>
          </section>
        )}
        <section className="card">
          <h2>{L('الاستلام', 'Pickup')}</h2>
          <p><b>{zone(o.pickup.zone)}</b></p>
          {o.pickup.details && <p className="muted">{o.pickup.details}</p>}
          <p className="muted small ltr">{o.pickup.lat.toFixed(5)}, {o.pickup.lng.toFixed(5)}</p>
        </section>
        <section className="card">
          <h2>{L('التسليم', 'Drop-off')}</h2>
          <p>{o.recipient.name} · <bdi dir="ltr">{formatLibyanPhone(o.recipient.phone)}</bdi></p>
          <p><b>{o.drop.zone ? zone(o.drop.zone) : L('بانتظار موقع المستلم', 'Waiting for the recipient’s pin')}</b>{o.drop.area ? ` · ${o.drop.area}` : ''}</p>
          {o.drop.landmark && <p className="muted">{o.drop.landmark}</p>}
          {o.drop.details && <p className="muted">{o.drop.details}</p>}
          {o.drop.lat !== null && <p className="muted small ltr">{o.drop.lat.toFixed(5)}, {o.drop.lng!.toFixed(5)}</p>}
        </section>
        <section className="card">
          <h2>{L('الطرد', 'Parcel')}</h2>
          <p>{SIZE_LABEL(L, o.parcel.size)} · {o.parcel.pieces} {L('قطعة', 'pcs')}{o.parcel.weightKg ? ` · ${o.parcel.weightKg} kg` : ''}</p>
          <p>{L(...VEHICLE_LABEL[o.vehicle])}</p>
          {o.parcel.description && <p className="muted">{o.parcel.description}</p>}
          {o.notes && <p className="muted">{o.notes}</p>}
          {o.photos.length > 0 && (
            <div className="order-photos">
              {o.photos.map((p, n) => (
                // Signed links from the API; they work for about an hour, so reload the page for fresh ones.
                <a key={p.id} href={p.url} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={p.url} alt={L(`صورة الطرد ${n + 1}`, `Parcel photo ${n + 1}`)} width={120} height={Math.round((120 * p.height) / p.width)} loading="lazy" />
                </a>
              ))}
            </div>
          )}
        </section>
        <section className="card">
          <h2>{L('المال', 'Money')}</h2>
          <p>{PAYMENT_LABEL(L, o.paymentMethod)} · {L('ثمن البضاعة', 'Goods')} <bdi dir="ltr">{formatLyd(o.goodsAmount)}</bdi> · {L('الرسوم على', 'Fee paid by')} {o.feePayer === 'seller' ? L('التاجر', 'seller') : L('المستلم', 'recipient')}</p>
          {q ? (
            <table className="sim-table">
              <tbody>{money.map(([k, v]) => <tr key={k}><td>{k}</td><td className="num">{formatLyd(v ?? 0)}</td></tr>)}</tbody>
            </table>
          ) : (
            <p className="muted">{L('يُحسب السعر حين يحدد المستلم موقعه.', 'The price is set when the recipient shares their pin.')}</p>
          )}
          {o.cancelledAt && <p className="muted">{L('أُلغي', 'Cancelled')}{o.cancelReason ? `: ${o.cancelReason}` : ''} · {L('رسوم الإلغاء', 'fee')} {formatLyd(o.cancellationFee)}</p>}
        </section>
      </div>
    </div>
  );
}
