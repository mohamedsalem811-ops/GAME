'use client';

import { useEffect, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { errorMessage, formatLyd, PLACE_NAMES, VOICE_MAX_SECONDS, type TransferInfo, type WindowChoice, addMapTiles, windowLabel } from '@wasly/shared';
import { WindowPicker } from '@/components/window-picker';
import { VoiceRecorder } from '@/components/voice-recorder';
import { TransferCard } from '@/components/transfer-card';
import { GrowthFooter, ShopHeader } from '@/components/brand';
import type { LocateInfo } from '@/lib/api';

type Point = { lat: number; lng: number };
const TRIPOLI: [number, number] = [32.875, 13.19];

/** The link the recipient gets: drop a pin on a real map, then the order goes to a driver. */
export function LivePinPage({ token, info, k }: { token: string; info: LocateInfo; k?: string }) {
  const [pin, setPin] = useState<Point | null>(null);
  const [locating, setLocating] = useState(false);
  const [details, setDetails] = useState(info.landmark ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [voiceSent, setVoiceSent] = useState<number | null>(null);
  const [done, setDone] = useState<{ toPay: number; transfer: TransferInfo | null } | null>(info.shared && info.toPay !== null ? { toPay: info.toPay, transfer: info.transfer } : null);
  const [moveAgain, setMoveAgain] = useState(false);
  const [confirmed, setConfirmed] = useState(false);
  // Keeping the place for next time: off until the customer ticks it.
  const [keep, setKeep] = useState(false);
  const [placeName, setPlaceName] = useState(PLACE_NAMES[0][0]);
  const [ownName, setOwnName] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(info.placeName ?? null);
  const places = info.places ?? [];
  // When the customer will be home: sent with the pin (or the confirm, or the saved place).
  const [win, setWin] = useState<WindowChoice>(info.window ? { kind: info.window.kind, start: info.window.start } : { kind: 'now' });
  const [winText, setWinText] = useState<string | null>(info.window ? windowLabel(info.window) : null);
  const windowBody = () => (info.windows && (win.kind !== 'now' || info.window) ? { window: win } : {});
  const chosenLabel = () => {
    if (win.kind === 'now' || !info.windows) return null;
    const w = win.kind === 'slot' ? info.windows.slots.find((x) => x.start === win.start) : info.windows.options.find((x) => x.kind === win.kind);
    return w ? windowLabel(w) : null;
  };
  /** Changed after sending: straight to the server. */
  async function changeWindow(w: WindowChoice) {
    setWin(w);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/locate/${token}/window`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(w) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'unknown');
      setWinText(data.window ? windowLabel(data.window) : null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const shop = info.shopName ?? 'المتجر';

  function locate() {
    if (!navigator.geolocation) {
      setError('location_failed');
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setPin({ lat: p.coords.latitude, lng: p.coords.longitude });
        setLocating(false);
      },
      (e) => {
        setError(e.code === e.PERMISSION_DENIED ? 'location_denied' : 'location_failed');
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  /** No pin: the area the shop gave is enough, and a driver will call when near. */
  async function confirmReady() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/locate/${token}/confirm`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ details: details.trim() || undefined, ...windowBody() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'unknown');
      setConfirmed(true);
      setWinText(chosenLabel());
      setDone({ toPay: data.toPay, transfer: data.transfer ?? null });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function send() {
    if (!pin) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/locate/${token}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...pin,
          details: details.trim() || undefined,
          ...(k ? { k } : {}),
          ...(k && keep && info.canSave ? { save: { name: (placeName === '' ? ownName : placeName).trim() || PLACE_NAMES[0][0] } } : {}),
          ...windowBody(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'unknown');
      setDone({ toPay: data.toPay, transfer: data.transfer ?? null });
      setWinText(chosenLabel());
      setSentTo(data.saved ? (placeName === '' ? ownName : placeName).trim() || PLACE_NAMES[0][0] : null);
      setMoveAgain(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  /** One tap on a saved place. */
  async function pickPlace(placeId: string, name: string) {
    if (!k) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/locate/${token}/place`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ placeId, k, ...windowBody() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error ?? 'unknown');
      setDone({ toPay: data.toPay, transfer: data.transfer ?? null });
      setWinText(chosenLabel());
      setSentTo(name);
      setMoveAgain(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  const errorText =
    error === 'location_denied'
      ? 'لم تسمح بمعرفة موقعك. ضع الدبوس على الخريطة بيدك.'
      : error === 'location_failed'
        ? 'تعذّر تحديد موقعك. ضع الدبوس على الخريطة بيدك.'
        : error
          ? errorMessage('ar', error)
          : null;

  // Once a driver has accepted, the place is fixed; only the office can move it.
  const canMove = info.status === 'awaiting_location' || info.status === 'pending';
  if (done && !moveAgain) {
    return (
      <main>
        <ShopHeader shop={shop} initial={shop.slice(0, 1)} />
        <section className="card" style={{ alignItems: 'center', textAlign: 'center', background: 'var(--success-soft)', borderColor: 'transparent' }} aria-live="polite">
          <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="var(--success)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7" />
          </svg>
          <h1>
            {confirmed
              ? `شكرًا ${info.recipientName}! أكّدت أنك جاهز`
              : sentTo
                ? `نوصل طلبك لـ«${sentTo}»`
                : `شكرًا ${info.recipientName}! وصلنا موقعك`}
          </h1>
          <p className="muted">
            {!canMove
              ? `طلبك (${info.code}) من ${shop} مع السائق الآن.`
              : winText
                ? `نوصّلوا طلبك (${info.code}) من ${shop}: ${winText}.`
                : `نبحث الآن عن سائق يوصل طلبك (${info.code}) من ${shop}.`}
          </p>
        </section>
        {canMove && info.windows ? <WindowPicker choices={info.windows} value={win} onChange={changeWindow} disabled={busy} /> : null}
        {errorText ? (
          <p role="alert" style={{ color: 'var(--danger)' }}>
            {errorText}
          </p>
        ) : null}
        {done.transfer ? (
          <TransferCard transfer={done.transfer} />
        ) : info.paymentMethod !== 'prepaid' || done.toPay > 0 ? (
          <section className="card">
            <span className="small muted">{info.paymentMethod === 'transfer' ? 'المبلغ المطلوب' : 'جهّز للسائق نقدًا'}</span>
            <span className="money" dir="rtl">
              {formatLyd(done.toPay)} د.ل
            </span>
          </section>
        ) : null}
        {info.deliveryCode ? (
          <section className="card" style={{ alignItems: 'center', textAlign: 'center' }}>
            <span className="small muted">رمز الاستلام</span>
            <span className="money" dir="ltr" style={{ letterSpacing: '0.3em' }}>
              {info.deliveryCode}
            </span>
            <p className="small muted">قل هذا الرمز للسائق عندما تستلم الطرد فقط، ولا تعطه لأحد قبل ذلك.</p>
          </section>
        ) : null}
        <VoiceNote token={token} sent={voiceSent} onSent={setVoiceSent} />
        {info.trackToken ? (
          <a className="btn btn-primary" href={`/t/${info.trackToken}`}>
            تابع طلبك على الخريطة
          </a>
        ) : null}
        {confirmed ? <p className="small muted">سيتصل بك السائق عندما يقترب من {info.area ?? 'منطقتك'}. أبقِ هاتفك قريبًا.</p> : null}
        {canMove ? (
          <button className="btn btn-ghost" onClick={() => setMoveAgain(true)}>
            {confirmed ? 'ضع دبوسًا ليصل السائق أسرع' : sentTo ? 'مش هناك؟ غيّر المكان' : 'غيّر مكان الدبوس'}
          </button>
        ) : null}
        {k ? (
          <a className="btn btn-ghost" href={`/places?t=${token}&k=${encodeURIComponent(k)}`}>
            مواقعي المحفوظة
          </a>
        ) : null}
        <GrowthFooter />
      </main>
    );
  }

  return (
    <main>
      <ShopHeader shop={shop} initial={shop.slice(0, 1)} />
      <div>
        <h1>أين نوصّل طلبك يا {info.recipientName}؟</h1>
        <p className="muted">ضع الدبوس على باب بيتك أو أقرب مكان يعرفه السائق.</p>
      </div>
      {info.windows ? <WindowPicker choices={info.windows} value={win} onChange={setWin} disabled={busy} /> : null}

      {k && places.length > 0 && canMove ? (
        <section className="card">
          <span className="small muted">أماكنك المحفوظة: اضغط مرة وطلبك يمشي</span>
          <div className="place-chips">
            {places.map((p) => (
              <button key={p.id} className="btn btn-secondary" disabled={busy} onClick={() => pickPlace(p.id, p.name)}>
                {p.name}
                {p.area ? <span className="small muted"> · {p.area}</span> : null}
                {p.verified ? <span className="small" aria-label="موقع مؤكد"> ✓</span> : null}
              </button>
            ))}
          </div>
          <span className="small muted">أو ضع دبوسًا لمكان جديد تحت.</span>
        </section>
      ) : null}

      <button className="btn btn-primary" onClick={locate} disabled={locating}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3.5 11L20.5 3.5 13 20.5l-2-7.5z" />
        </svg>
        {locating ? 'نحدد موقعك…' : 'استخدم موقعي الآن'}
      </button>

      <PinMap pin={pin} onPin={setPin} />
      <p className="small muted" aria-live="polite">
        {pin ? 'تم وضع الدبوس. اسحبه أو اضغط على الخريطة لتحريكه.' : 'أو اضغط على الخريطة لوضع الدبوس بيدك.'}
      </p>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor="details">أقرب معلم (اختياري)</label>
        <input id="details" value={details} onChange={(e) => setDetails(e.target.value)} placeholder="مثلًا: العمارة الثانية بعد الجامع، الدور الثالث" maxLength={200} />
      </div>
      <VoiceNote token={token} sent={voiceSent} onSent={setVoiceSent} />

      {k && info.canSave ? (
        <div className="card" style={{ gap: 8 }}>
          <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
            <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} style={{ width: 22, height: 22, marginTop: 2 }} />
            <span>
              <b>احفظ موقعي لطلباتي القادمة من أي محل</b>
              <br />
              <span className="small muted">المحلات تشوف اسم المنطقة فقط، والسائق وحده يشوف المكان. تقدر تمسحه متى ما تبي.</span>
            </span>
          </label>
          {keep ? (
            <div className="place-chips">
              {PLACE_NAMES.map(([ar]) => (
                <button key={ar} type="button" className={`btn ${placeName === ar ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setPlaceName(ar)}>
                  {ar}
                </button>
              ))}
              <button type="button" className={`btn ${placeName === '' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setPlaceName('')}>
                اسم آخر
              </button>
              {placeName === '' ? <input value={ownName} onChange={(e) => setOwnName(e.target.value)} maxLength={30} placeholder="مثلًا: بيت جدّي" aria-label="اسم المكان" /> : null}
            </div>
          ) : null}
        </div>
      ) : null}

      {errorText ? (
        <p role="alert" style={{ color: 'var(--danger)' }}>
          {errorText}
        </p>
      ) : null}
      <button className="btn btn-accent" disabled={!pin || busy} onClick={send}>
        {busy ? 'نرسل…' : 'أرسل موقعي'}
      </button>
      {!pin && (
        <p className="small muted" style={{ textAlign: 'center' }}>
          ضع الدبوس أولًا لتتمكن من الإرسال.
        </p>
      )}
      {info.canConfirm && !moveAgain ? (
        <section className="card">
          <p>
            <b>لا تريد وضع دبوس؟</b> يكفي أن تؤكد أنك جاهز لاستلام الطلب{info.area ? ` في ${info.area}` : ''}، ويتصل بك السائق عندما يقترب.
          </p>
          <button className="btn btn-secondary" disabled={busy} onClick={confirmReady}>
            أنا جاهز، أرسلوا السائق
          </button>
        </section>
      ) : null}
      <GrowthFooter />
    </main>
  );
}

/** Directions for the driver, spoken: easier than typing them for many people. */
function VoiceNote({ token, sent, onSent }: { token: string; sent: number | null; onSent: (seconds: number) => void }) {
  if (sent !== null) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <p className="small" style={{ color: 'var(--success)', margin: 0 }} aria-live="polite">
          وصلت رسالتك الصوتية ({Math.round(sent)} ثانية)، وسيسمعها السائق.
        </p>
        <VoiceRecorder<{ seconds: number }> url={`/api/locate/${token}/voice`} label="سجّل رسالة أخرى" onSent={(d) => onSent(d.seconds)} />
      </div>
    );
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <span className="small muted">أو قل للسائق كيف يصل لبابك برسالة صوتية (حتى {VOICE_MAX_SECONDS} ثانية، اختياري).</span>
      <VoiceRecorder<{ seconds: number }> url={`/api/locate/${token}/voice`} label="سجّل وصفًا صوتيًا للسائق" onSent={(d) => onSent(d.seconds)} />
    </div>
  );
}

export function PinMap({ pin, onPin }: { pin: Point | null; onPin: (p: Point) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const marker = useRef<Leaflet.Marker | null>(null);
  const lf = useRef<typeof Leaflet | null>(null);
  const onPinRef = useRef(onPin);
  onPinRef.current = onPin;
  // The map loads after the first paint: a pin given from the start is placed once it is ready.
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    import('leaflet').then((mod) => {
      if (cancelled || !el.current || map.current) return;
      const L = (mod as unknown as { default: typeof Leaflet }).default ?? mod;
      lf.current = L;
      const m = L.map(el.current).setView(TRIPOLI, 12);
      addMapTiles(L, m);
      m.on('click', (e: Leaflet.LeafletMouseEvent) => onPinRef.current({ lat: e.latlng.lat, lng: e.latlng.lng }));
      map.current = m;
      setReady(true);
    });
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      marker.current = null;
    };
  }, []);

  useEffect(() => {
    const L = lf.current;
    const m = map.current;
    if (!L || !m || !pin) return;
    if (!marker.current) {
      const icon = L.divIcon({
        className: 'pin-icon',
        html: '<svg width="36" height="46" viewBox="-14 -40 28 42"><path d="M0 0 C-6-9-12-15-12-25 A12 12 0 1 1 12-25 C12-15 6-9 0 0Z" fill="#CCF23D" stroke="#12160F" stroke-width="1.5"/><circle cx="0" cy="-25" r="4.5" fill="#12160F"/></svg>',
        iconSize: [36, 46],
        iconAnchor: [18, 44],
      });
      marker.current = L.marker([pin.lat, pin.lng], { draggable: true, icon, keyboard: false }).addTo(m);
      marker.current.on('dragend', () => {
        const ll = marker.current!.getLatLng();
        onPinRef.current({ lat: ll.lat, lng: ll.lng });
      });
    } else {
      marker.current.setLatLng([pin.lat, pin.lng]);
    }
    m.setView([pin.lat, pin.lng], Math.max(m.getZoom(), 16));
  }, [pin, ready]);

  return <div ref={el} className="map live-map" role="application" aria-label="خريطة: اضغط لوضع الدبوس" />;
}
