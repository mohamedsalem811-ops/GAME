'use client';

import { useEffect, useRef, useState } from 'react';
import { errorMessage, VOICE_MAX_SECONDS, VOICE_MIN_SECONDS } from '@wasly/shared';

const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** Safari records mp4, Chrome and Firefox record webm; the server turns both into one format. */
function pickType() {
  if (typeof MediaRecorder === 'undefined') return null;
  for (const t of ['audio/mp4', 'audio/webm;codecs=opus', 'audio/webm']) if (MediaRecorder.isTypeSupported(t)) return t;
  return '';
}

/**
 * Tap to record, then send or cancel. It stops and sends by itself at
 * 30 seconds. Uploads to `url` and hands the answer to `onSent`.
 */
export function VoiceRecorder<T>({ url, label, onSent, disabled }: { url: string; label: string; onSent: (data: T) => void; disabled?: boolean }) {
  const [seconds, setSeconds] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const rec = useRef<{ recorder: MediaRecorder; stream: MediaStream; started: number; send: boolean; timer: ReturnType<typeof setInterval> } | null>(null);

  useEffect(
    () => () => {
      // Leaving the page while recording: let go of the microphone.
      const r = rec.current;
      if (r) {
        r.send = false;
        clearInterval(r.timer);
        if (r.recorder.state !== 'inactive') r.recorder.stop();
        r.stream.getTracks().forEach((t) => t.stop());
      }
    },
    [],
  );

  async function start() {
    setError(null);
    const type = pickType();
    if (type === null || !navigator.mediaDevices?.getUserMedia) return setError('لا يدعم متصفحك التسجيل الصوتي. اكتب للسائق بدلًا من ذلك.');
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    } catch {
      return setError('اسمح للصفحة باستخدام الميكروفون لتسجّل رسالة صوتية.');
    }
    const recorder = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 48000 } : undefined);
    const chunks: Blob[] = [];
    recorder.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    recorder.onstop = async () => {
      const r = rec.current;
      rec.current = null;
      stream.getTracks().forEach((t) => t.stop());
      setSeconds(null);
      if (!r?.send) return;
      if ((Date.now() - r.started) / 1000 < VOICE_MIN_SECONDS) return setError('التسجيل قصير جدًا. اضغط وتكلّم ثم أرسل.');
      const blob = new Blob(chunks, { type: recorder.mimeType || type || 'audio/webm' });
      const form = new FormData();
      form.append('audio', blob, blob.type.includes('mp4') ? 'voice.m4a' : 'voice.webm');
      setBusy(true);
      const res = await fetch(url, { method: 'POST', body: form }).catch(() => null);
      const data = await res?.json().catch(() => null);
      setBusy(false);
      if (res?.ok) onSent(data as T);
      else setError(errorMessage('ar', data?.error ?? 'network'));
    };
    const started = Date.now();
    const timer = setInterval(() => {
      const s = (Date.now() - started) / 1000;
      setSeconds(Math.min(s, VOICE_MAX_SECONDS));
      if (s >= VOICE_MAX_SECONDS) stop(true);
    }, 200);
    rec.current = { recorder, stream, started, send: false, timer };
    recorder.start(1000);
    setSeconds(0);
  }

  function stop(send: boolean) {
    const r = rec.current;
    if (!r || r.recorder.state === 'inactive') return;
    r.send = send;
    clearInterval(r.timer);
    r.recorder.stop();
  }

  if (seconds !== null) {
    return (
      <div className="recording" aria-live="polite">
        <button type="button" className="btn btn-ghost" style={{ width: 'auto', minHeight: 44 }} onClick={() => stop(false)} aria-label="ألغِ التسجيل">
          إلغاء
        </button>
        <span className="rec-dot" aria-hidden="true" />
        <span dir="ltr" style={{ fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
          {clock(seconds)} / {clock(VOICE_MAX_SECONDS)}
        </span>
        <span className="rec-track" aria-hidden="true">
          <span style={{ width: `${(seconds / VOICE_MAX_SECONDS) * 100}%` }} />
        </span>
        <button type="button" className="btn btn-accent" style={{ width: 'auto', minHeight: 44 }} onClick={() => stop(true)} disabled={seconds < VOICE_MIN_SECONDS}>
          أرسل
        </button>
      </div>
    );
  }

  return (
    <>
      <button type="button" className="btn btn-secondary" onClick={start} disabled={disabled || busy}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="9" y="3.5" width="6" height="11" rx="3" />
          <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" />
        </svg>
        {busy ? 'نرسل التسجيل…' : label}
      </button>
      {error && (
        <p role="alert" style={{ color: 'var(--danger)', margin: 0 }}>
          {error}
        </p>
      )}
    </>
  );
}
