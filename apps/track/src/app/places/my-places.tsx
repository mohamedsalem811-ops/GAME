'use client';

import { useCallback, useEffect, useState } from 'react';
import { errorMessage, MY_PLACES_SESSION_HEADER, PLACE_NAMES, type MyPlaceView } from '@wasly/shared';
import { GrowthFooter, ShopHeader } from '@/components/brand';
import { PinMap } from '../p/[id]/live-pin';

const STORE = 'wasly-places-session';
type Point = { lat: number; lng: number };

/** "مواقعي": the customer sees, renames, moves and deletes the places they saved. */
export function MyPlaces({ link }: { link: { token: string; k: string } | null }) {
  const [session, setSession] = useState<string | null>(null);
  const [places, setPlaces] = useState<MyPlaceView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [gone, setGone] = useState(false);

  const call = useCallback(
    async <T,>(path: string, method = 'GET', body?: object, s = session): Promise<T | null> => {
      setError(null);
      const res = await fetch(`/api/places${path}`, {
        method,
        headers: { 'content-type': 'application/json', ...(s ? { [MY_PLACES_SESSION_HEADER]: s } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      }).catch(() => null);
      const data = res ? await res.json().catch(() => ({})) : { error: 'network' };
      if (res?.ok) return data as T;
      if (res?.status === 401 && s) {
        sessionStorage.removeItem(STORE);
        setSession(null);
        setPlaces(null);
      }
      setError(errorMessage('ar', data.error ?? 'network'));
      return null;
    },
    [session],
  );

  const load = useCallback(async (s: string) => {
    const list = await call<MyPlaceView[]>('', 'GET', undefined, s);
    if (list) setPlaces(list);
  }, [call]);

  // Open: a session kept for this tab, or Wasly's own link.
  useEffect(() => {
    const kept = sessionStorage.getItem(STORE);
    if (kept) {
      setSession(kept);
      void load(kept);
      return;
    }
    if (link) {
      void call<{ session: string }>('/session', 'POST', link, null).then((r) => {
        if (!r) return;
        sessionStorage.setItem(STORE, r.session);
        setSession(r.session);
        void load(r.session);
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function signedIn(s: string) {
    sessionStorage.setItem(STORE, s);
    setSession(s);
    void load(s);
  }

  async function forgetAll() {
    if (!window.confirm('نمسح كل أماكنك المحفوظة ونصائح السائقين عنها؟ ما نقدروش نرجعوها.')) return;
    if (await call('', 'DELETE')) {
      sessionStorage.removeItem(STORE);
      setSession(null);
      setPlaces(null);
      setGone(true);
    }
  }

  return (
    <main>
      <ShopHeader shop="وصّلي" initial="و" />
      <div>
        <h1>مواقعي</h1>
        <p className="muted">الأماكن اللي حفظتها لطلباتك من أي محل.</p>
      </div>

      {gone ? (
        <section className="card" aria-live="polite">
          <b>مسحنا كل شيء.</b>
          <p className="small muted">ما عاد عندنا أي مكان محفوظ لرقمك، ولا قائمة المحلات اللي وصّلنا لك منها.</p>
        </section>
      ) : !session ? (
        link && !error ? (
          <p className="muted">نفتح صفحتك…</p>
        ) : (
          <SignIn onSignedIn={signedIn} />
        )
      ) : places === null ? (
        <p className="muted">لحظة…</p>
      ) : places.length === 0 ? (
        <section className="card">
          <b>ما عندك أماكن محفوظة.</b>
          <p className="small muted">لما توصلك رسالة من وصّلي فيها رابط الموقع، علّم «احفظ موقعي» عند إرسال الدبوس.</p>
        </section>
      ) : (
        places.map((p) => <PlaceCard key={p.id} place={p} call={call} onChanged={(np) => setPlaces((all) => (np ? all!.map((x) => (x.id === np.id ? np : x)) : all!.filter((x) => x.id !== p.id)))} />)
      )}

      {error ? (
        <p role="alert" style={{ color: 'var(--danger)' }}>
          {error}
        </p>
      ) : null}

      {session && places ? (
        <button className="btn btn-ghost" style={{ color: 'var(--danger)' }} onClick={forgetAll}>
          امسح كل شيء
        </button>
      ) : null}

      <section className="card">
        <b>خصوصيتك</b>
        <p className="small muted">
          نحفظ المكان فقط لما تختار «احفظ موقعي». المحلات تشوف اسم المنطقة، والسائق اللي يوصّل طلبك وحده يشوف المكان على الخريطة. المكان اللي ما
          استعملته 12 شهر نمسحوه وحده، وتقدر تمسح أي مكان أو كل شيء من هنا متى ما تبي. [يؤكدها المحامي]
        </p>
      </section>
      <GrowthFooter />
    </main>
  );
}

function SignIn({ onSignedIn }: { onSignedIn: (s: string) => void }) {
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function post<T>(path: string, body: object): Promise<T | null> {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/places${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    setBusy(false);
    const data = res ? await res.json().catch(() => ({})) : { error: 'network' };
    if (res?.ok) return data as T;
    setError(errorMessage('ar', data.error ?? 'network'));
    return null;
  }

  return (
    <section className="card" style={{ gap: 10 }}>
      <label htmlFor="phone">رقم هاتفك</label>
      <input id="phone" dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="091 234 5678" disabled={sent} />
      {sent ? (
        <>
          <label htmlFor="code">الرمز اللي وصلك في رسالة</label>
          <input id="code" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
          <button className="btn btn-primary" disabled={busy || code.length !== 6} onClick={async () => {
            const r = await post<{ session: string }>('/session', { phone, code });
            if (r) onSignedIn(r.session);
          }}>
            افتح مواقعي
          </button>
        </>
      ) : (
        <button className="btn btn-primary" disabled={busy || phone.replace(/\D/g, '').length < 9} onClick={async () => {
          if (await post('/code', { phone })) setSent(true);
        }}>
          أرسل لي رمز
        </button>
      )}
      {error ? (
        <p role="alert" style={{ color: 'var(--danger)' }}>
          {error}
        </p>
      ) : null}
    </section>
  );
}

type Call = <T>(path: string, method?: string, body?: object) => Promise<T | null>;

function PlaceCard({ place, call, onChanged }: { place: MyPlaceView; call: Call; onChanged: (p: MyPlaceView | null) => void }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(place.name);
  const [details, setDetails] = useState(place.details ?? '');
  const [moving, setMoving] = useState(false);
  const [pin, setPin] = useState<Point | null>(null);
  const [busy, setBusy] = useState(false);

  async function save(body: object) {
    setBusy(true);
    const p = await call<MyPlaceView>(`/${place.id}`, 'PATCH', body);
    setBusy(false);
    if (p) {
      onChanged(p);
      setEditing(false);
      setMoving(false);
    }
  }

  return (
    <section className="card" style={{ gap: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
        <b>📍 {place.name}</b>
        <span className="small muted">
          {place.area ?? ''}
          {place.verified ? ' · ✓ مؤكد' : ''}
        </span>
      </div>
      {place.details ? <span className="small muted">{place.details}</span> : null}

      {editing ? (
        <>
          <div className="place-chips">
            {PLACE_NAMES.map(([ar]) => (
              <button key={ar} type="button" className={`btn ${name === ar ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setName(ar)}>
                {ar}
              </button>
            ))}
          </div>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={30} aria-label="اسم المكان" />
          <input value={details} onChange={(e) => setDetails(e.target.value)} maxLength={200} placeholder="أقرب معلم، الدور…" aria-label="أقرب معلم" />
          <button className="btn btn-primary" disabled={busy || !name.trim()} onClick={() => save({ name: name.trim(), details: details.trim() || null })}>
            احفظ
          </button>
        </>
      ) : null}

      {moving ? (
        <>
          <PinMap pin={pin} onPin={setPin} />
          <span className="small muted">حرّك الدبوس لباب المكان. بعد ما تحرّكه يرجع «مؤكد» مع أول توصيلة.</span>
          <button className="btn btn-primary" disabled={busy || !pin || (pin.lat === place.lat && pin.lng === place.lng)} onClick={() => pin && save(pin)}>
            احفظ المكان الجديد
          </button>
        </>
      ) : null}

      {place.tips.length ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <span className="small muted">نصائح السائقين عن بابك:</span>
          {place.tips.map((t) => (
            <div key={t.id} style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
              <span className="small">💡 {t.text}</span>
              <button className="btn btn-ghost small" disabled={busy} onClick={async () => {
                if (await call(`/${place.id}/tips/${t.id}`, 'DELETE')) onChanged({ ...place, tips: place.tips.filter((x) => x.id !== t.id) });
              }}>
                امسح
              </button>
            </div>
          ))}
        </div>
      ) : null}

      <div className="place-chips">
        <button className="btn btn-secondary" onClick={() => { setEditing((v) => !v); setMoving(false); }}>
          غيّر الاسم
        </button>
        <button className="btn btn-secondary" onClick={() => { setMoving((v) => !v); setPin({ lat: place.lat, lng: place.lng }); setEditing(false); }}>
          حرّك الدبوس
        </button>
        <button className="btn btn-ghost" style={{ color: 'var(--danger)' }} disabled={busy} onClick={async () => {
          if (!window.confirm(`نمسح «${place.name}»؟`)) return;
          if (await call(`/${place.id}`, 'DELETE')) onChanged(null);
        }}>
          امسح
        </button>
      </div>
    </section>
  );
}
