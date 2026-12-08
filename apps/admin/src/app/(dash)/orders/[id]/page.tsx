import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ChatMessage, ChatView, formatLibyanPhone, formatLyd } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import { AdminOrder, EVENT_LABEL, FAIL_REASON_LABEL, PAYMENT_LABEL, PHOTO_KIND_LABEL, SIZE_LABEL, STATUS } from '@/lib/orders';
import { backendFetch, currentUser } from '@/lib/session';
import { OrderMoney } from '@/components/money/order-money';
import { MONEY_ROLES } from '@/lib/money';
import { AssignDriver } from '@/components/tower/assign-driver';
import { ASSIGN_ROLES } from '@/lib/tower';
import { OfficeTools } from '@/components/orders/office-tools';
import { OFFICE_ORDER_ROLES } from '@wasly/shared';
import { makeL, VEHICLE_LABEL } from '@/lib/text';
import '../../studio.css';

/** Where recipients open their tracking links. */
const TRACK_URL = (process.env.PUBLIC_TRACK_URL ?? 'https://track-test.wasl.com.ly').replace(/\/$/, '');

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { lang } = await getT();
  const L = makeL(lang);
  const res = await backendFetch(`/admin/orders/${id}`);
  if (!res.ok) notFound();
  const o: AdminOrder = await res.json();
  const me = (await currentUser())!;
  const settings: { cancellationFee: number } | null = await backendFetch('/admin/settings/pricing').then((r) => (r.ok ? r.json() : null), () => null);
  const chats: ChatView[] = await backendFetch(`/admin/orders/${id}/chat`).then((r) => (r.ok ? r.json() : []), () => []);
  const ROLE: Record<ChatMessage['from'], [string, string]> = { seller: ['التاجر', 'Seller'], driver: ['السائق', 'Driver'], recipient: ['المستلم', 'Recipient'], staff: ['وصّلي', 'Wasly'] };
  const when = (at: string) => new Date(at).toLocaleString(lang === 'ar' ? 'ar-LY' : 'en-GB', { timeZone: 'Africa/Tripoli', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });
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
      {o.status === 'failed' && (
        <p className="setup-banner" role="alert">
          {L('تعذّر التسليم', 'Delivery failed')}{o.failReason ? `: ${FAIL_REASON_LABEL(L, o.failReason)}` : ''}. {L('السائق يرجع الطرد للتاجر.', 'The driver is taking the parcel back to the seller.')}
        </p>
      )}
      {ASSIGN_ROLES.includes(me.role) && (o.status === 'pending' || o.status === 'assigned') && (
        <section className="card">
          <h2>{o.driver ? L('نقل الطلب', 'Move the order') : L('أعطِ الطلب لسائق', 'Give to a driver')}</h2>
          <AssignDriver lang={lang} order={{ id: o.id, status: o.status, driverId: o.driver?.id ?? null, pickup: o.pickup, vehicle: o.vehicle }} />
        </section>
      )}
      {(OFFICE_ORDER_ROLES as readonly string[]).includes(me.role) && (
        <OfficeTools
          lang={lang}
          cancellationFee={settings?.cancellationFee ?? 0}
          order={{ id: o.id, status: o.status, hasDriver: !!o.driver, hasCode: !!o.hasCode, recipient: o.recipient, landmark: o.drop.landmark, area: o.drop.area, notes: o.notes ?? null, drop: { lat: o.drop.lat, lng: o.drop.lng } }}
        />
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
          {o.seller && (
            <p>
              <Link href={`/sellers/${o.sellerId}`}><b>{o.seller.shopName ?? o.seller.name ?? '—'}</b></Link> · <a href={`tel:${o.seller.phone}`}><bdi dir="ltr">{formatLibyanPhone(o.seller.phone)}</bdi></a>
            </p>
          )}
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
                <figure key={p.id} style={{ margin: 0 }}>
                  <a href={p.url} target="_blank" rel="noreferrer">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={p.url} alt={`${PHOTO_KIND_LABEL(L, p.kind)} ${n + 1}`} width={120} height={Math.round((120 * p.height) / p.width)} loading="lazy" />
                  </a>
                  <figcaption className="small muted">{PHOTO_KIND_LABEL(L, p.kind)}</figcaption>
                </figure>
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
          {o.deliveryCode && <p>{L('رمز الاستلام', 'Delivery code')}: <b dir="ltr">{o.deliveryCode}</b></p>}
          {o.cashCollected ? <p>{L('جمع السائق', 'Driver collected')} <bdi dir="ltr">{formatLyd(o.cashCollected)}</bdi></p> : null}
          {o.rating && (
            <p>
              {L('تقييم المستلم', 'Recipient rating')}: <span aria-label={`${o.rating.stars}/5`}>{'★'.repeat(o.rating.stars)}{'☆'.repeat(5 - o.rating.stars)}</span>
              {o.rating.comment ? ` · «${o.rating.comment}»` : ''}
            </p>
          )}
          {o.trackToken && (
            <p>
              <a href={`${TRACK_URL}/t/${o.trackToken}`} target="_blank" rel="noreferrer">{L('صفحة التتبع التي يراها المستلم', 'The tracking page the recipient sees')}</a>
            </p>
          )}
          {o.cancelledAt && <p className="muted">{L('أُلغي', 'Cancelled')}{o.cancelReason ? `: ${o.cancelReason}` : ''} · {L('رسوم الإلغاء', 'fee')} {formatLyd(o.cancellationFee)}</p>}
        </section>
        <OrderMoney lang={lang} orderId={o.id} status={o.status} canAct={MONEY_ROLES.includes(me.role)} />
        {o.events && o.events.length > 0 && (
          <section className="card">
            <h2>{L('ما حدث', 'Timeline')}</h2>
            <table className="sim-table">
              <tbody>
                {o.events.map((e, n) => (
                  <tr key={n}>
                    <td className="num" dir="ltr">{new Date(e.at).toLocaleString(lang === 'ar' ? 'ar-LY' : 'en-GB', { timeZone: 'Africa/Tripoli', hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' })}</td>
                    <td>{EVENT_LABEL(L, e)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}
        {chats.filter((c) => c.messages.length > 0).map((c) => (
          <section className="card" key={c.thread}>
            <h2>{c.thread === 'seller_driver' ? L('محادثة التاجر والسائق', 'Seller and driver chat') : L('محادثة السائق والمستلم', 'Driver and recipient chat')}</h2>
            <table className="sim-table">
              <tbody>
                {c.messages.map((m) => (
                  <tr key={m.id}>
                    <td className="num" dir="ltr">{when(m.at)}</td>
                    <td><b>{L(...ROLE[m.from])}{m.fromName ? ` · ${m.fromName}` : ''}</b></td>
                    <td>
                      {m.text}
                      {m.voice && <audio controls preload="metadata" src={m.voice.url} style={{ height: 36, verticalAlign: 'middle' }} aria-label={L(`رسالة صوتية، ${Math.round(m.voice.seconds)} ثانية`, `Voice message, ${Math.round(m.voice.seconds)} seconds`)} />}
                      {m.photo && <a href={m.photo.url} target="_blank" rel="noreferrer">{L('صورة', 'Photo')}</a>}
                      {m.location && <a href={`https://www.google.com/maps/search/?api=1&query=${m.location.lat},${m.location.lng}`} target="_blank" rel="noreferrer">{L('موقع', 'Location')}</a>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))}
      </div>
    </div>
  );
}
