'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { VoiceRecorder } from '@/components/voice-recorder';
import { CHAT_POLL_MS, CHAT_TEXT_MAX, ChatMessage, ChatView, errorMessage, QUICK_REPLIES } from '@wasly/shared';

const mapsLink = (lat: number, lng: number) => `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;

/** The recipient messages the driver from the tracking page: text, quick replies and their location. */
export function ChatPanel({ token, unread, open, driverName }: { token: string; unread: number; open: boolean; driverName: string }) {
  const [shown, setShown] = useState(false);
  const [chat, setChat] = useState<ChatView | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);
  const lastAt = useRef<string | undefined>(undefined);

  const merge = useCallback((next: ChatView) => {
    setChat((prev) => {
      if (!prev) return next;
      const seen = new Set(prev.messages.map((m) => m.id));
      const fresh = next.messages.filter((m) => !seen.has(m.id));
      return { ...next, messages: fresh.length ? [...prev.messages, ...fresh] : prev.messages };
    });
  }, []);

  useEffect(() => {
    lastAt.current = chat?.messages[chat.messages.length - 1]?.at;
    end.current?.scrollIntoView({ block: 'nearest' });
  }, [chat]);

  useEffect(() => {
    if (!shown) return;
    let stop = false;
    const load = async (after?: string) => {
      if (document.hidden) return;
      const res = await fetch(`/api/track/${token}/chat${after ? `?after=${encodeURIComponent(after)}` : ''}`, { cache: 'no-store' }).catch(() => null);
      if (!stop && res?.ok) merge(await res.json());
    };
    load();
    const timer = setInterval(() => load(lastAt.current), CHAT_POLL_MS);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [shown, token, merge]);

  async function send(body: object) {
    setBusy(true);
    setError(null);
    const res = await fetch(`/api/track/${token}/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
    const data = await res?.json().catch(() => null);
    setBusy(false);
    if (res?.ok) {
      merge(data);
      return true;
    }
    setError(errorMessage('ar', data?.error ?? 'network'));
    return false;
  }

  async function sendText(t: string) {
    if (t.trim() && (await send({ kind: 'text', text: t.trim() }))) setText('');
  }

  function sendLocation() {
    if (!navigator.geolocation) return setError('تعذّر تحديد موقعك.');
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => send({ kind: 'location', lat: p.coords.latitude, lng: p.coords.longitude }),
      () => {
        setBusy(false);
        setError('لم تسمح بمعرفة موقعك، أو تعذّر تحديده.');
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  if (!shown) {
    return (
      <button className={unread ? 'btn btn-accent' : 'btn btn-secondary'} onClick={() => setShown(true)}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 5h16v11H10l-6 4z" />
        </svg>
        {unread ? `رسالة جديدة من ${driverName} (${unread})` : `راسل ${driverName}`}
      </button>
    );
  }

  return (
    <section className="card chat" aria-label={`المحادثة مع ${driverName}`}>
      <div className="row between">
        <strong>المحادثة مع {driverName}</strong>
        <button className="btn btn-ghost" style={{ width: 'auto', minHeight: 40 }} onClick={() => setShown(false)}>
          إخفاء
        </button>
      </div>
      <div className="chat-list" aria-live="polite">
        {!chat ? (
          <p className="small muted">جارٍ التحميل…</p>
        ) : chat.messages.length === 0 ? (
          <p className="small muted">اكتب للسائق إن احتجت شيئًا، مثل مكان الباب أو موعد نزولك.</p>
        ) : (
          chat.messages.map((m) => <Bubble key={m.id} m={m} />)
        )}
        <div ref={end} />
      </div>
      {open && chat?.open !== false ? (
        <>
          <div className="chips">
            {(QUICK_REPLIES.recipient.driver_recipient ?? []).map(([ar]) => (
              <button key={ar} className="chip" disabled={busy} onClick={() => sendText(ar)}>
                {ar}
              </button>
            ))}
          </div>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              sendText(text);
            }}
          >
            <input value={text} onChange={(e) => setText(e.target.value)} maxLength={CHAT_TEXT_MAX} placeholder="اكتب رسالة…" aria-label="الرسالة" />
            <button className="btn btn-accent" type="submit" disabled={busy || !text.trim()} style={{ width: 'auto' }}>
              أرسل
            </button>
          </form>
          <VoiceRecorder<ChatView> url={`/api/track/${token}/chat/voice`} label="سجّل رسالة صوتية" onSent={merge} disabled={busy} />
          <button className="btn btn-secondary" onClick={sendLocation} disabled={busy}>
            أرسل موقعي الآن للسائق
          </button>
        </>
      ) : (
        <p className="small muted">انتهى الطلب، والمحادثة للقراءة فقط.</p>
      )}
      {error && (
        <p role="alert" style={{ color: 'var(--danger)', margin: 0 }}>
          {error}
        </p>
      )}
    </section>
  );
}

function Bubble({ m }: { m: ChatMessage }) {
  const time = new Date(m.at).toLocaleTimeString('ar-LY', { timeZone: 'Africa/Tripoli', hour: 'numeric', minute: '2-digit' });
  return (
    <div className={m.mine ? 'bubble mine' : 'bubble'}>
      {!m.mine && <span className="small muted">{m.fromName ?? 'السائق'}</span>}
      {m.photo && (
        <a href={m.photo.url} target="_blank" rel="noreferrer">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={m.photo.url} alt="صورة من السائق" style={{ maxWidth: '100%', borderRadius: 12 }} />
        </a>
      )}
      {m.location && (
        <a href={mapsLink(m.location.lat, m.location.lng)} target="_blank" rel="noreferrer">
          {m.mine ? 'أرسلتَ موقعك. افتحه في الخريطة' : 'أرسل موقعه. افتحه في الخريطة'}
        </a>
      )}
      {m.voice && (
        <audio controls preload="metadata" src={m.voice.url} aria-label={`رسالة صوتية، ${Math.round(m.voice.seconds)} ثانية`}>
          <a href={m.voice.url}>استمع للرسالة الصوتية</a>
        </audio>
      )}
      {m.text && <span>{m.text}</span>}
      <span className="small muted" style={{ alignSelf: 'flex-end' }}>
        {time}
      </span>
    </div>
  );
}
