'use client';

import { useEffect, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { errorMessage, formatLyd, HANDLING_CUSTOMER_TEXT, HANDLING_LABELS, TrackStage, TrackView, addMapTiles, windowLabel, type WindowChoice } from '@wasly/shared';
import { WindowPicker } from '@/components/window-picker';
import { GrowthFooter, RoadLine, ShopHeader } from '@/components/brand';
import { ChatPanel } from './chat-panel';
import { TransferCard } from '@/components/transfer-card';

const POLL_MS = 5000;
const MOVING: TrackStage[] = ['finding_driver', 'to_pickup', 'on_the_way', 'arrived'];

const TITLE: Record<TrackStage, (t: TrackView) => string> = {
  waiting_location: () => 'ننتظر موقعك',
  finding_driver: () => 'نبحث عن سائق لطلبك',
  to_pickup: (t) => `${t.driver?.firstName ?? 'السائق'} في طريقه إلى المتجر`,
  on_the_way: () => 'طلبك في الطريق إليك',
  arrived: (t) => `${t.driver?.firstName ?? 'السائق'} عند بابك`,
  delivered: () => 'وصل طلبك',
  not_delivered: () => 'لم نتمكن من توصيل طلبك',
  cancelled: () => 'أُلغي هذا الطلب',
};

const VEHICLE: Record<string, string> = { motorbike: 'دراجة نارية', car: 'سيارة', van: 'فان', truck: 'شاحنة' };

/** What the recipient sees: where the order is, when it arrives, how much to prepare. */
export function LiveTrackPage({ token, initial }: { token: string; initial: TrackView }) {
  const [t, setT] = useState(initial);
  const moving = MOVING.includes(t.stage);

  // Check every few seconds while the order moves, and right away when the page comes back into view.
  useEffect(() => {
    if (!moving) return;
    let stop = false;
    const load = async () => {
      if (document.hidden) return;
      const res = await fetch(`/api/track/${token}`, { cache: 'no-store' }).catch(() => null);
      if (!stop && res?.ok) setT(await res.json());
    };
    const timer = setInterval(load, POLL_MS);
    document.addEventListener('visibilitychange', load);
    return () => {
      stop = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [moving, token]);

  const shop = t.shopName ?? 'المتجر';
  const d = t.driver;
  return (
    <main>
      <ShopHeader shop={shop} initial={shop.slice(0, 1)} />
      <section className="hero" aria-live="polite">
        <span className="small muted">
          طلب <bdi dir="ltr">{t.code}</bdi>
        </span>
        <h1 style={{ margin: 0 }}>{TITLE[t.stage](t)}</h1>
        {t.stage !== 'cancelled' && t.stage !== 'not_delivered' && <RoadLine progress={t.progress} stops={['المتجر', 'في الطريق', 'عندك']} />}
        <p className="muted" style={{ margin: 0 }}>{subtitle(t)}</p>
      </section>

      {(t.stage === 'on_the_way' || t.stage === 'arrived') && <TrackMap driver={t.driverAt} drop={t.drop} />}

      {t.window && moving ? (
        <section className="card">
          <span className="small muted">⏰ موعد التسليم</span>
          <strong>{windowLabel(t.window)}</strong>
        </section>
      ) : null}
      {t.windows && moving ? <TrackWindow token={token} t={t} onChanged={setT} /> : null}

      {t.readyFrom && !t.window && moving && (
        <section className="card">
          <span className="small muted">🕒 المحل مقفل الآن</span>
          <strong>
            يطلع طلبك وقت الفتح:{' '}
            {new Date(t.readyFrom).toLocaleString('ar-LY', { timeZone: 'Africa/Tripoli', weekday: 'long', hour: 'numeric', minute: '2-digit' })}
          </strong>
        </section>
      )}

      {t.tryStartedAt && t.tryMinutes ? <TryClock startedAt={t.tryStartedAt} minutes={t.tryMinutes} /> : null}

      {!!t.handling?.length && moving && (
        <section className="card">
          <span className="small muted">تعليمات المتجر</span>
          <ul className="rules">
            {t.handling.map((h) => (
              <li key={h}>
                <span aria-hidden="true">{HANDLING_LABELS[h].icon}</span> {HANDLING_CUSTOMER_TEXT[h].ar.replace('{minutes}', String(t.tryMinutes ?? 5))}
              </li>
            ))}
          </ul>
        </section>
      )}

      {t.deliveryCode && (
        <section className="card" style={{ alignItems: 'center', textAlign: 'center', borderColor: 'var(--accent)', borderWidth: 2 }}>
          <span className="small muted">رمز الاستلام</span>
          <span className="money" dir="ltr" style={{ letterSpacing: '0.3em' }}>
            {t.deliveryCode}
          </span>
          <p className="small muted" style={{ margin: 0 }}>قل هذا الرمز للسائق عندما تستلم الطرد فقط، ولا تعطه لأحد قبل ذلك.</p>
        </section>
      )}

      {t.transfer && t.stage !== 'cancelled' && t.stage !== 'delivered' && t.stage !== 'not_delivered' && <TransferCard transfer={t.transfer} live />}

      {t.toPay !== null && moving && (
        <section className="card">
          <span className="small muted">جهّز المبلغ نقدًا</span>
          <span className="money">{formatLyd(t.toPay)} د.ل</span>
          <span className="small muted">يشمل ثمن الطلب والتوصيل.</span>
        </section>
      )}

      {d && moving && (
        <section className="card">
          <div className="row">
            <div className="avatar" style={{ background: 'var(--brand-soft)', color: 'var(--brand)' }} aria-hidden="true">
              {(d.firstName ?? 'س').slice(0, 1)}
            </div>
            <div>
              <strong>{d.firstName ?? 'سائق وصّلي'}</strong>
              <div className="small muted">
                {[d.vehicleType ? VEHICLE[d.vehicleType] : null, d.vehicleModel].filter(Boolean).join(' · ')}
                {d.plate ? (
                  <>
                    {' · '}
                    <bdi dir="ltr">{d.plate}</bdi>
                  </>
                ) : null}
              </div>
            </div>
          </div>
          {d.phone && (
            <a className="btn btn-primary" href={`tel:${d.phone}`}>
              اتصل بالسائق
            </a>
          )}
          {t.chatOpen && <ChatPanel token={token} unread={t.chatUnread} open={t.chatOpen} driverName={d.firstName ?? 'السائق'} />}
        </section>
      )}

      {t.stage === 'not_delivered' && (
        <section className="card">
          <p style={{ margin: 0 }}>يرجع الطرد إلى {shop}. تواصل معهم لترتيب موعد آخر.</p>
        </section>
      )}

      {(t.canRate || t.rating) && <Rating token={token} t={t} onRated={setT} shop={shop} />}

      {t.steps.length > 0 && <Steps steps={t.steps} />}
      <ReportProblem token={token} />
      <GrowthFooter />
    </main>
  );
}

function subtitle(t: TrackView): string {
  switch (t.stage) {
    case 'finding_driver':
      return 'سنخبرك هنا حين يقبل سائق طلبك.';
    case 'to_pickup':
      return 'يستلم السائق طلبك من المتجر ثم يتجه إليك.';
    case 'on_the_way':
      return t.etaMinutes !== null ? `يصل خلال ${t.etaMinutes} ${t.etaMinutes <= 10 ? 'دقائق' : 'دقيقة'} تقريبًا` : 'السائق في الطريق إليك.';
    case 'arrived':
      return 'اخرج لاستلام طلبك.';
    case 'delivered':
      return 'شكرًا لاستخدامك وصّلي.';
    default:
      return '';
  }
}

const STEP_TEXT: Partial<Record<TrackStage, string>> = {
  finding_driver: 'بدأ البحث عن سائق',
  to_pickup: 'قبل سائق الطلب',
  on_the_way: 'استلم السائق الطرد',
  arrived: 'وصل السائق إليك',
  delivered: 'تم التسليم',
  not_delivered: 'تعذّر التسليم',
  cancelled: 'أُلغي الطلب',
};

function Steps({ steps }: { steps: TrackView['steps'] }) {
  const time = (iso: string) => new Date(iso).toLocaleTimeString('ar-LY', { timeZone: 'Africa/Tripoli', hour: 'numeric', minute: '2-digit' });
  return (
    <section className="card">
      <strong>مراحل الطلب</strong>
      <ol className="steps">
        {steps.map((s) => (
          <li key={s.stage}>
            <span>{STEP_TEXT[s.stage]}</span>
            <span className="small muted">{time(s.at)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

function Rating({ token, t, onRated, shop }: { token: string; t: TrackView; onRated: (t: TrackView) => void; shop: string }) {
  const [stars, setStars] = useState(t.rating?.stars ?? 0);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/track/${token}/rating`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ stars, comment: comment.trim() || undefined }),
    }).catch(() => null);
    const body = await res?.json().catch(() => null);
    setBusy(false);
    if (res?.ok) onRated(body);
    else setError(errorMessage('ar', body?.error ?? 'network'));
  }

  if (t.rating) {
    return (
      <section className="card" style={{ alignItems: 'center', textAlign: 'center' }}>
        <span aria-label={`${t.rating.stars} من 5`} style={{ fontSize: 28, color: 'var(--warning)' }}>
          {'★'.repeat(t.rating.stars)}
          <span style={{ color: 'var(--border)' }}>{'★'.repeat(5 - t.rating.stars)}</span>
        </span>
        <p className="small muted" style={{ margin: 0 }}>شكرًا! وصل تقييمك إلى وصّلي.</p>
      </section>
    );
  }
  return (
    <section className="card" style={{ alignItems: 'center', textAlign: 'center' }}>
      <h2 style={{ fontSize: 20, margin: 0 }}>كيف كان التوصيل؟</h2>
      <div className="row" role="radiogroup" aria-label="التقييم">
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={stars === n}
            aria-label={`${n} من 5`}
            onClick={() => setStars(n)}
            style={{ background: 'none', border: 0, fontSize: 36, cursor: 'pointer', color: n <= stars ? 'var(--warning)' : 'var(--border)', minWidth: 44, minHeight: 44 }}
          >
            ★
          </button>
        ))}
      </div>
      {stars > 0 && (
        <>
          <input value={comment} onChange={(e) => setComment(e.target.value)} maxLength={500} placeholder={`ملاحظة لوصّلي أو لـ ${shop} (اختياري)`} aria-label="ملاحظة" />
          <button className="btn btn-accent" onClick={send} disabled={busy}>
            {busy ? 'نرسل…' : 'أرسل التقييم'}
          </button>
        </>
      )}
      {error && (
        <p role="alert" style={{ color: 'var(--danger)', margin: 0 }}>
          {error}
        </p>
      )}
    </section>
  );
}

/** A problem with the delivery goes to Wasly's support team, who call back on the order's phone number. */
function ReportProblem({ token }: { token: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [code, setCode] = useState<string | null>(null);

  async function send() {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/track/${token}/support`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: text.trim() }),
    }).catch(() => null);
    const body = await res?.json().catch(() => null);
    setBusy(false);
    if (res?.ok) setCode(body.code);
    else setError(errorMessage('ar', body?.error ?? 'network'));
  }

  if (code) {
    return (
      <section className="card" role="status">
        <p style={{ margin: 0 }}>
          وصلت رسالتك إلى فريق وصّلي (رقمها <bdi dir="ltr">{code}</bdi>). سنتصل بك على رقمك قريبًا.
        </p>
      </section>
    );
  }
  if (!open) {
    return (
      <button type="button" className="btn btn-ghost" onClick={() => setOpen(true)}>
        أبلغ وصّلي عن مشكلة
      </button>
    );
  }
  return (
    <section className="card">
      <h2 style={{ fontSize: 20, margin: 0 }}>ما المشكلة؟</h2>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={1000}
        rows={4}
        aria-label="ما المشكلة؟"
        placeholder="مثلًا: الطرد وصل متضررًا، أو تأخّر كثيرًا."
      />
      <button className="btn btn-accent" onClick={send} disabled={busy || text.trim().length < 3}>
        {busy ? 'نرسل…' : 'أرسل إلى وصّلي'}
      </button>
      {error && (
        <p role="alert" style={{ color: 'var(--danger)', margin: 0 }}>
          {error}
        </p>
      )}
    </section>
  );
}

const PIN_SVG =
  '<svg width="36" height="46" viewBox="-14 -40 28 42"><path d="M0 0 C-6-9-12-15-12-25 A12 12 0 1 1 12-25 C12-15 6-9 0 0Z" fill="#CCF23D" stroke="#12160F" stroke-width="1.5"/><circle cx="0" cy="-25" r="4.5" fill="#12160F"/></svg>';
const DRIVER_SVG =
  '<svg width="40" height="40" viewBox="0 0 40 40"><circle cx="20" cy="20" r="17" fill="#12160F" stroke="#CCF23D" stroke-width="3"/><g transform="translate(8 8) scale(1)" fill="none" stroke="#CCF23D" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="17" r="2.8"/><circle cx="18" cy="17" r="2.8"/><path d="M6 17h6.5l3-7.5H19M15.5 9.5L14 5.5h-2.5M9 13h4"/></g></svg>';

/** The driver moving towards the recipient's pin. */
function TrackMap({ driver, drop }: { driver: TrackView['driverAt']; drop: TrackView['drop'] }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const lf = useRef<typeof Leaflet | null>(null);
  const driverMarker = useRef<Leaflet.Marker | null>(null);
  const dropMarker = useRef<Leaflet.Marker | null>(null);
  const fitted = useRef(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    import('leaflet').then((mod) => {
      if (cancelled || !el.current || map.current) return;
      const L = (mod as unknown as { default: typeof Leaflet }).default ?? mod;
      lf.current = L;
      const m = L.map(el.current, { zoomControl: true, attributionControl: true }).setView([32.875, 13.19], 13);
      addMapTiles(L, m);
      map.current = m;
      setReady(true);
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      driverMarker.current = null;
      dropMarker.current = null;
    };
  }, []);

  useEffect(() => {
    const L = lf.current;
    const m = map.current;
    if (!ready || !L || !m) return;
    const place = (ref: React.RefObject<Leaflet.Marker | null>, at: { lat: number; lng: number } | null, html: string, size: [number, number], anchor: [number, number], label: string) => {
      if (!at) {
        ref.current?.remove();
        ref.current = null;
        return;
      }
      if (ref.current) ref.current.setLatLng([at.lat, at.lng]);
      else ref.current = L.marker([at.lat, at.lng], { icon: L.divIcon({ className: 'pin-icon', html, iconSize: size, iconAnchor: anchor }), keyboard: false, title: label, alt: label }).addTo(m);
    };
    place(dropMarker, drop, PIN_SVG, [36, 46], [18, 44], 'مكانك');
    place(driverMarker, driver, DRIVER_SVG, [40, 40], [20, 20], 'السائق');
    // Frame both once; after that the recipient may pan and zoom as they like.
    if (!fitted.current && (driver || drop)) {
      const pts = [driver, drop].filter((p): p is { lat: number; lng: number } => !!p).map((p) => [p.lat, p.lng] as [number, number]);
      if (pts.length === 2) m.fitBounds(pts, { padding: [48, 48], maxZoom: 16 });
      else m.setView(pts[0], 15);
      fitted.current = pts.length === 2;
    }
  }, [ready, driver, drop]);

  const seconds = driver ? Math.round((Date.now() - new Date(driver.at).getTime()) / 1000) : null;
  return (
    <section className="card" style={{ padding: 0, overflow: 'hidden' }}>
      <div ref={el} className="live-map" style={{ cursor: 'grab' }} role="img" aria-label="خريطة تُظهر السائق ومكانك" />
      {seconds !== null && seconds > 120 && (
        <p className="small muted" style={{ margin: '8px 16px' }}>
          آخر موقع للسائق قبل {Math.round(seconds / 60)} دقيقة. ربما ضعفت الشبكة عنده.
        </p>
      )}
    </section>
  );
}

/** The paid trying-on wait, counting down while the driver waits at the door. */
function TryClock({ startedAt, minutes }: { startedAt: string; minutes: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const left = Math.max(0, new Date(startedAt).getTime() + minutes * 60_000 - now) / 1000;
  const clock = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
  return (
    <section className="card" style={{ alignItems: 'center', textAlign: 'center', borderColor: left <= 60 ? 'var(--warning, #b7791f)' : 'var(--accent)', borderWidth: 2 }} aria-live="polite">
      <span className="small muted">👗 وقت القياس</span>
      <span className="money" dir="ltr">{clock}</span>
      <p className="small muted" style={{ margin: 0 }}>
        {left === 0 ? 'انتهى وقت القياس. أخبر السائق بما ستأخذه.' : left <= 60 ? 'باقي دقيقة واحدة.' : 'خذ وقتك في القياس، والسائق ينتظرك.'}
      </p>
    </section>
  );
}

/** Until a driver has it, the customer can change when they will be home. */
function TrackWindow({ token, t, onChanged }: { token: string; t: TrackView; onChanged: (t: TrackView) => void }) {
  const [win, setWin] = useState<WindowChoice>(t.window ? { kind: t.window.kind, start: t.window.start } : { kind: 'now' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function change(w: WindowChoice) {
    setWin(w);
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/track/${token}/window`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(w) }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : { error: 'network' };
    setBusy(false);
    if (!res?.ok) return setError(errorMessage('ar', data.error ?? 'network'));
    const fresh = await fetch(`/api/track/${token}`, { cache: 'no-store' }).catch(() => null);
    if (fresh?.ok) onChanged(await fresh.json());
  }
  return (
    <>
      <WindowPicker choices={t.windows!} value={win} onChange={change} disabled={busy} />
      {error ? (
        <p role="alert" style={{ color: 'var(--danger)' }}>
          {error}
        </p>
      ) : null}
    </>
  );
}
