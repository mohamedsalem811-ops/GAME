'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { formatLibyanPhone, formatLyd, HANDLING_LABELS, Language, TowerAlert, TowerOrder, TowerStage, TowerView, tripoliClock, windowLabel } from '@wasly/shared';
import { api, makeL, L as LType } from '@/lib/text';
import { FAIL_REASON_LABEL, PAYMENT_LABEL, STATUS, STEP_LABEL } from '@/lib/orders';
import { TowerMap, DRIVER_COLOR } from './tower-map';
import { AssignDriver } from './assign-driver';

const POLL_MS = 5000;

const ALERT_TEXT = (L: LType, a: TowerAlert): string => {
  const n = a.data ?? {};
  switch (a.kind) {
    case 'no_driver': return L(`لم يقبله أي سائق (${n.round ?? 0} جولات)`, `No driver accepted (${n.round ?? 0} rounds)`);
    case 'failed': return L(`تعذّر التسليم${n.reason ? `: ${FAIL_REASON_LABEL(L, String(n.reason))}` : ''} — يرجع للتاجر`, `Delivery failed${n.reason ? `: ${FAIL_REASON_LABEL(L, String(n.reason))}` : ''} — going back`);
    case 'stalled': return L('السائق لا يتحرك', 'Driver not moving');
    case 'drop_wait': return L('عند المستلم ولم يسلّم — لا يرد غالبًا', 'At the recipient, not delivered — likely no answer');
    case 'transfer_wait': return L('السائق عند الباب والتحويل لم يُؤكَّد', 'Driver at the door, transfer not confirmed');
    case 'pickup_wait': return L('السائق ينتظر عند التاجر', 'Driver waiting at the seller');
    case 'pin_wait': return L('المستلم لم يرسل موقعه', 'Recipient has not sent a pin');
    case 'driver_late': return L(`سائق تأخر في تسليم ${formatLyd(Number(n.owed ?? 0))} د.ل`, `Driver late handing in ${formatLyd(Number(n.owed ?? 0))} LYD`);
    case 'driver_limit': return L(`سائق فوق حد النقود: ${formatLyd(Number(n.owed ?? 0))} د.ل`, `Driver over the cash limit: ${formatLyd(Number(n.owed ?? 0))} LYD`);
    case 'window_late': return L(`سيفوّت موعد الزبون (ينتهي ${tripoliClock(String(n.end))}) — اتصل بالسائق أو بالزبون`, `Will miss the customer's window (ends ${tripoliClock(String(n.end))}) — call the driver or the customer`);
    case 'step_refused': return L(`رُفضت خطوة «${STEP_LABEL(L, String(n.step ?? ''))}» حفظها الهاتف بلا إشارة — اتصل بالسائق`, `A saved “${STEP_LABEL(L, String(n.step ?? ''))}” step was refused — call the driver`);
  }
};

const SEV: Record<string, [string, string]> = { urgent: ['عاجل', 'Urgent'], soon: ['قريبًا', 'Soon'], watch: ['متابعة', 'Watch'] };
const COLUMNS: { key: TowerStage | 'problem'; ar: string; en: string }[] = [
  { key: 'searching', ar: 'نبحث عن سائق', en: 'Finding a driver' },
  { key: 'to_pickup', ar: 'إلى الاستلام', en: 'To pickup' },
  { key: 'to_drop', ar: 'إلى المستلم', en: 'To drop-off' },
  { key: 'problem', ar: 'مشكلة', en: 'Problem' },
];

/** Tripoli clock time, with the weekday when it is not today. */
function clock(iso: string) {
  const d = new Date(iso);
  const opts: Intl.DateTimeFormatOptions = { timeZone: 'Africa/Tripoli', hour: '2-digit', minute: '2-digit', hour12: false };
  const day = (x: Date) => x.toLocaleDateString('en-CA', { timeZone: 'Africa/Tripoli' });
  if (day(d) !== day(new Date())) opts.weekday = 'short';
  return d.toLocaleString('en-GB', opts);
}

function ago(L: LType, iso: string, now: number) {
  const m = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (m < 1) return L('الآن', 'now');
  if (m < 60) return L(`منذ ${m} د`, `${m} min`);
  const h = Math.floor(m / 60);
  return L(`منذ ${h} س ${m % 60} د`, `${h} h ${m % 60} min`);
}

export function ControlTower({ lang, canAssign }: { lang: Language; canAssign: boolean }) {
  const L = makeL(lang);
  const [view, setView] = useState<TowerView | null>(null);
  const [failed, setFailed] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<'map' | 'board'>('map');
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async () => {
    const r = await api<TowerView>('/admin/tower');
    if (r.ok) {
      setView(r.data);
      setNow(Date.now());
    }
    setFailed(!r.ok);
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load();
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [load]);

  const flagged = useMemo(() => new Set((view?.alerts ?? []).map((a) => a.orderId).filter((x): x is string => !!x)), [view]);
  const byId = useMemo(() => new Map((view?.orders ?? []).map((o) => [o.id, o])), [view]);
  const driverById = useMemo(() => new Map((view?.drivers ?? []).map((d) => [d.id, d])), [view]);
  const selected = selectedId ? (byId.get(selectedId) ?? null) : null;

  if (!view) {
    return <p className={failed ? 'error' : 'muted'}>{failed ? L('تعذّر تحميل البرج.', 'Could not load the tower.') : L('جارٍ التحميل…', 'Loading…')}</p>;
  }

  const k = view.kpis;
  const column = (key: TowerStage | 'problem') =>
    view.orders.filter((o) => (key === 'problem' ? flagged.has(o.id) || o.stage === 'returning' : !flagged.has(o.id) && o.stage === key));

  const orderCard = (o: TowerOrder) => {
    const d = o.driverId ? driverById.get(o.driverId) : null;
    return (
      <li key={o.id}>
        <button type="button" className={`board-card${o.id === selectedId ? ' is-selected' : ''}`} onClick={() => setSelectedId(o.id)}>
          <span className="row between"><b dir="ltr">{o.code}</b><span className="muted small">{ago(L, o.createdAt, now)}</span></span>
          <span className="small">{o.seller.shopName ?? o.seller.name ?? '—'} → {o.recipient.name}</span>
          {o.readyFrom ? (
            <span className="held small">{L(`🕒 مجدول · يُرسل ${clock(o.readyFrom)}`, `🕒 Scheduled · sends ${clock(o.readyFrom)}`)}</span>
          ) : (
            <span className="muted small">{d ? <bdi>{d.name ?? formatLibyanPhone(d.phone)}</bdi> : L(`جولة ${o.dispatchRound}`, `Round ${o.dispatchRound}`)}</span>
          )}
          {o.window ? <span className="held small">{L(`⏰ ${windowLabel(o.window, 'ar')}`, `⏰ ${windowLabel(o.window, 'en')}`)}</span> : null}
          {o.handling.length > 0 && <span className="small" title={o.handling.map((h) => HANDLING_LABELS[h][lang]).join('، ')}>{o.handling.map((h) => HANDLING_LABELS[h].icon).join(' ')}</span>}
          {o.sentLater > 0 && <span className="sent-later small">{L(`📵 ${o.sentLater} خطوات أُرسلت لاحقًا`, `📵 ${o.sentLater} step(s) sent later`)}</span>}
        </button>
      </li>
    );
  };

  return (
    <div className="tower-live">
      <div className="kpis">
        <div className="kpi kpi-accent"><span>{L('طلبات نشطة', 'Active orders')}</span><strong>{k.active}</strong><span className="small">{L(`${k.searching} تبحث عن سائق`, `${k.searching} finding a driver`)}</span></div>
        <div className="kpi"><span>{L('سائقون متصلون', 'Drivers online')}</span><strong>{k.onlineDrivers}</strong><span className="small">{L(`${k.freeDrivers} متاحون`, `${k.freeDrivers} free`)}</span></div>
        <div className="kpi"><span>{L('سُلّم اليوم', 'Delivered today')}</span><strong>{k.deliveredToday}</strong></div>
        <div className="kpi"><span>{L('متوسط الوقت حتى الاستلام', 'Avg time to pickup')}</span><strong>{k.avgPickupMinutes ?? '—'}</strong><span className="small">{L('دقيقة، اليوم', 'min, today')}</span></div>
        <div className="kpi"><span>{L('نقود مع السائقين', 'Cash with drivers')}</span><strong>{formatLyd(k.cashWithDrivers)}</strong><span className="small">{L('د.ل', 'LYD')}</span></div>
      </div>

      <div className="tower-main">
        <section className="inbox" aria-labelledby="inbox-h">
          <div className="row between">
            <h2 id="inbox-h">{L('يحتاج تدخّلك', 'Needs a person')}</h2>
            {view.alerts.length > 0 && <span className="count">{view.alerts.length}</span>}
          </div>
          {view.alerts.length === 0 ? (
            <p className="muted">{L('لا شيء الآن. كل الطلبات تمشي وحدها.', 'Nothing right now. Every order is running on its own.')}</p>
          ) : (
            <ul>
              {view.alerts.map((a, n) => {
                const o = a.orderId ? byId.get(a.orderId) : null;
                const d = a.driverId ? driverById.get(a.driverId) : null;
                const body = (
                  <>
                    <span className={`sev sev-${a.severity}`}>{L(...SEV[a.severity])}</span>
                    <span className="inbox-title">{ALERT_TEXT(L, a)}</span>
                    <span className="muted small">
                      {o ? <bdi dir="ltr">{o.code}</bdi> : null}
                      {o && d ? ' · ' : null}
                      {d ? <bdi>{d.name ?? formatLibyanPhone(d.phone)}</bdi> : null} · {ago(L, a.since, now)}
                    </span>
                  </>
                );
                return (
                  <li key={`${a.kind}-${a.orderId ?? a.driverId}-${n}`}>
                    {o ? (
                      <button type="button" className={`inbox-item${o.id === selectedId ? ' is-selected' : ''}`} onClick={() => setSelectedId(o.id)}>{body}</button>
                    ) : (
                      <Link className="inbox-item" href={d ? `/money/desk?driver=${d.id}` : '#'}>{body}</Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <section className="map-panel">
          <div className="row between">
            <div className="tabs" role="tablist">
              <button type="button" role="tab" aria-selected={tab === 'map'} className={tab === 'map' ? 'tab is-on' : 'tab'} onClick={() => setTab('map')}>{L('الخريطة', 'Map')}</button>
              <button type="button" role="tab" aria-selected={tab === 'board'} className={tab === 'board' ? 'tab is-on' : 'tab'} onClick={() => setTab('board')}>{L('لوحة الطلبات', 'Order board')}</button>
            </div>
            <span className="muted small">{L('يتحدّث كل 5 ثوانٍ', 'Updates every 5 seconds')}</span>
          </div>
          {tab === 'map' ? (
            <>
              <TowerMap orders={view.orders} drivers={view.drivers} selectedId={selectedId} flagged={flagged} onSelect={setSelectedId} labels={{ pickup: L('الاستلام', 'Pickup'), drop: L('التسليم', 'Drop-off') }} />
              <div className="legend small">
                <span><i style={{ background: DRIVER_COLOR.free }} />{L('سائق متاح', 'Free driver')}</span>
                <span><i style={{ background: DRIVER_COLOR.busy }} />{L('معه طلب', 'On an order')}</span>
                <span><i style={{ background: DRIVER_COLOR.blocked }} />{L('موقوف (نقود)', 'Stopped (cash)')}</span>
                <span><i style={{ background: '#fff', border: '3px solid #071f1d', borderRadius: 999 }} />{L('طلب', 'Order')}</span>
              </div>
            </>
          ) : (
            <div className="board">
              {COLUMNS.map((c) => {
                const list = column(c.key);
                return (
                  <div key={c.key} className={`board-col${c.key === 'problem' ? ' is-problem' : ''}`}>
                    <h3>{L(c.ar, c.en)} <span className="muted">{list.length}</span></h3>
                    <ul>{list.map(orderCard)}</ul>
                  </div>
                );
              })}
            </div>
          )}

          {selected && (
            <div className="detail">
              <div className="row between">
                <h3><bdi dir="ltr">{selected.code}</bdi> <span className={`status ${STATUS[selected.status].tone}`}>{L(STATUS[selected.status].ar, STATUS[selected.status].en)}</span></h3>
                <div className="actions">
                  <Link className="button btn-secondary" href={`/orders/${selected.id}`}>{L('افتح الطلب', 'Open order')}</Link>
                  <button type="button" className="btn-secondary" onClick={() => setSelectedId(null)}>{L('إغلاق', 'Close')}</button>
                </div>
              </div>
              <p>
                {L('التاجر', 'Seller')}: <b>{selected.seller.shopName ?? selected.seller.name ?? '—'}</b> · <a href={`tel:${selected.seller.phone}`} dir="ltr">{formatLibyanPhone(selected.seller.phone)}</a>
                {selected.pickup.zone ? <span className="muted"> · {selected.pickup.zone}</span> : null}
              </p>
              <p>
                {L('المستلم', 'Recipient')}: <b>{selected.recipient.name}</b> · <a href={`tel:${selected.recipient.phone}`} dir="ltr">{formatLibyanPhone(selected.recipient.phone)}</a>
                {selected.drop.zone ? <span className="muted"> · {selected.drop.zone}</span> : null}
              </p>
              {(() => {
                const d = selected.driverId ? driverById.get(selected.driverId) : null;
                return d ? (
                  <p>
                    {L('السائق', 'Driver')}: <b><Link href={`/drivers/${d.id}`}>{d.name ?? '—'}</Link></b> · <a href={`tel:${d.phone}`} dir="ltr">{formatLibyanPhone(d.phone)}</a>
                    {d.lastSeenAt ? <span className="muted"> · {L('آخر موقع', 'last seen')} {ago(L, d.lastSeenAt, now)}</span> : null}
                  </p>
                ) : null;
              })()}
              <p className="muted small">
                {PAYMENT_LABEL(L, selected.paymentMethod)}
                {selected.cashToCollect > 0 ? ` · ${L('يحصّل', 'collects')} ${formatLyd(selected.cashToCollect)} ${L('د.ل', 'LYD')}` : ''}
              </p>
              {selected.sentLater > 0 && (
                <p className="sent-later small">
                  {L(
                    `📵 ${selected.sentLater} خطوات حفظها هاتف السائق بلا إشارة وأرسلها لاحقًا. التفاصيل في سجل الطلب.`,
                    `📵 ${selected.sentLater} step(s) saved on the driver's phone with no signal and sent later. Details in the order's timeline.`,
                  )}
                </p>
              )}
              {canAssign && <AssignDriver key={selected.id + (selected.driverId ?? '')} lang={lang} order={selected} drivers={view.drivers} onDone={load} />}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
