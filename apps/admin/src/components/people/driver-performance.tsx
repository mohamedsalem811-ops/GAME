import Link from 'next/link';
import { DriverPerformance, formatLyd, Language } from '@wasly/shared';
import { makeL } from '@/lib/text';
import { signed } from '@/lib/money';
import { STATUS } from '@/lib/orders';
import { RecentOrders, StatsCard } from './stats';

/** How a driver is doing: now, the last 30 days and all time. */
export function DriverPerformanceView({ lang, driverId, p, canSeeMoney }: { lang: Language; driverId: string; p: DriverPerformance; canSeeMoney: boolean }) {
  const L = makeL(lang);
  const when = (iso: string) => new Date(iso).toLocaleString(lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Tripoli' });
  const l30 = p.last30;
  const acceptRate = l30.offers ? `${Math.round((l30.accepted / l30.offers) * 100)}% (${l30.accepted}/${l30.offers})` : '—';
  return (
    <>
      <section className="card">
        <h2>{L('الآن', 'Now')}</h2>
        <div className="perf-now">
          {p.online ? <span className="status done">{L('متصل', 'Online')}</span> : <span className="status info">{L('غير متصل', 'Offline')}</span>}
          {p.lastSeenAt && <span className="muted">{L('آخر موقع', 'Last location')} {when(p.lastSeenAt)}</span>}
          {p.currentOrder ? (
            <span>
              {L('على الطلب', 'On order')} <Link href={`/orders/${p.currentOrder.id}`}><bdi dir="ltr"><b>{p.currentOrder.code}</b></bdi></Link>{' '}
              <span className={`status ${STATUS[p.currentOrder.status].tone}`}>{L(STATUS[p.currentOrder.status].ar, STATUS[p.currentOrder.status].en)}</span>
            </span>
          ) : (
            <span className="muted">{L('بلا طلب', 'No order')}</span>
          )}
          <span>
            {L('النقود معه', 'Cash held')}: <b className="num">{signed(p.cashOwed)}</b> {L('د.ل', 'LYD')}
            {canSeeMoney && <> · <Link href={`/money/desk?driver=${driverId}`}>{L('مكتب النقود', 'Cash desk')}</Link></>}
          </span>
        </div>
      </section>
      <div className="settings-grid">
        <StatsCard
          lang={lang}
          title={L('آخر 30 يومًا', 'Last 30 days')}
          stats={l30}
          sellerRating
          extra={[
            [L('قبول العروض', 'Offers accepted'), acceptRate],
            [L('أرجعها قبل الاستلام', 'Given back before pickup'), l30.released],
            [L('طلبات بخطوات أُرسلت لاحقًا (بلا إشارة)', 'Orders with steps sent later (no signal)'), l30.sentLater],
            [L('خطوات محفوظة رُفضت عند وصولها', 'Saved steps refused on arrival'), l30.refusedSteps],
            [L('أرباحه', 'Earnings'), `${formatLyd(l30.earnings)} ${L('د.ل', 'LYD')}`],
          ]}
        />
        <StatsCard lang={lang} title={L('منذ البداية', 'All time')} stats={p.all} sellerRating />
      </div>
      <RecentOrders lang={lang} orders={p.recent} amountLabel={L('حصة السائق', "Driver’s share")} />
    </>
  );
}
