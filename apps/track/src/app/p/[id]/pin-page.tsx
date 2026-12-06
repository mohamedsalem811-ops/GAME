'use client';

import { useState } from 'react';
import { BRAND_COLORS } from '@wasly/shared';
import { GrowthFooter, ShopHeader } from '@/components/brand';
import { SAMPLE } from '@/lib/sample';

type Pin = { x: number; y: number } | null;

/** The link the customer gets by SMS: drop a pin, add a landmark or a voice note. */
export function PinPage({ id }: { id: string }) {
  const [pin, setPin] = useState<Pin>(null);
  const [locating, setLocating] = useState(false);
  const [landmark, setLandmark] = useState('');
  const [voice, setVoice] = useState(false);
  const [sent, setSent] = useState(false);

  function useMyLocation() {
    setLocating(true);
    // Prototype: a real page asks the browser for the location; here the pin lands near the mosque.
    setTimeout(() => {
      setPin({ x: 205, y: 128 });
      setLocating(false);
    }, 700);
  }

  if (sent) {
    return (
      <main>
        <ShopHeader shop={SAMPLE.shop} initial={SAMPLE.initial} />
        <section className="card" style={{ alignItems: 'center', textAlign: 'center', background: 'var(--success-soft)', borderColor: 'transparent' }} aria-live="polite">
          <svg width="56" height="56" viewBox="0 0 24 24" fill="none" stroke="var(--success)" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M5 12.5l4.5 4.5L19 7" />
          </svg>
          <h1>شكرًا! وصلنا موقعك</h1>
          <p className="muted">سيصلك طلبك من {SAMPLE.shop}. نرسل لك رابط التتبع عندما يستلمه السائق.</p>
        </section>
        <a className="btn btn-secondary" href={`/t/${id}`}>
          افتح صفحة التتبع
        </a>
        <GrowthFooter />
      </main>
    );
  }

  return (
    <main>
      <ShopHeader shop={SAMPLE.shop} initial={SAMPLE.initial} />
      <div>
        <h1>أين نوصّل طلبك؟</h1>
        <p className="muted">ضع الدبوس على باب بيتك أو أقرب مكان يعرفه السائق.</p>
      </div>

      <button className="btn btn-primary" onClick={useMyLocation} disabled={locating}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3.5 11L20.5 3.5 13 20.5l-2-7.5z" />
        </svg>
        {locating ? 'نحدد موقعك…' : 'استخدم موقعي الآن'}
      </button>

      <div
        className="map"
        role="application"
        aria-label="خريطة: اضغط لوضع الدبوس"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setPin({ x: ((e.clientX - r.left) / r.width) * 360, y: ((e.clientY - r.top) / r.height) * 240 });
        }}
      >
        <svg viewBox="0 0 360 240">
          <rect width="360" height="240" fill="#E6ECE8" />
          <rect x="20" y="20" width="110" height="80" rx="6" fill="#D8E2DC" />
          <rect x="160" y="20" width="180" height="80" rx="6" fill="#D8E2DC" />
          <rect x="20" y="140" width="110" height="80" rx="6" fill="#D8E2DC" />
          <rect x="160" y="140" width="80" height="80" rx="6" fill="#CFE3D4" />
          <rect x="270" y="140" width="70" height="80" rx="6" fill="#D8E2DC" />
          <path d="M0 120H360M145 0V240M255 120V240" stroke="#FFFFFF" strokeWidth="16" />
          <g transform="translate(196 52)">
            <rect x="-14" y="-6" width="28" height="22" rx="3" fill="#B7C9BF" />
            <path d="M0-20 C8-12 8-6 0-6 C-8-6-8-12 0-20Z" fill="#9FB5A9" />
            <text x="0" y="34" fontSize="11" textAnchor="middle" fill="#3A4A47" fontFamily="inherit">جامع مولاي محمد</text>
          </g>
          <text x="200" y="186" fontSize="11" textAnchor="middle" fill="#3A4A47" fontFamily="inherit">حديقة</text>
          <text x="75" y="186" fontSize="11" textAnchor="middle" fill="#3A4A47" fontFamily="inherit">مدرسة النور</text>
          <text x="300" y="114" fontSize="10" textAnchor="middle" fill="#6B7C78" fontFamily="inherit">شارع الشط</text>
          {pin && (
            <g transform={`translate(${pin.x} ${pin.y})`}>
              <ellipse cx="0" cy="0" rx="8" ry="3" fill="rgba(0,0,0,.2)" />
              <path d="M0 0 C-6-9-12-15-12-25 A12 12 0 1 1 12-25 C12-15 6-9 0 0Z" fill={BRAND_COLORS.saffron} stroke={BRAND_COLORS.night} strokeWidth="1.5" />
              <circle cx="0" cy="-25" r="4.5" fill={BRAND_COLORS.night} />
            </g>
          )}
        </svg>
      </div>
      <p className="small muted" aria-live="polite">
        {pin ? 'تم وضع الدبوس. اضغط على الخريطة لتحريكه.' : 'أو اضغط على الخريطة لوضع الدبوس بيدك.'}
      </p>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <label htmlFor="landmark">أقرب معلم (اختياري)</label>
        <input id="landmark" value={landmark} onChange={(e) => setLandmark(e.target.value)} placeholder="مثلًا: العمارة الثانية بعد الجامع، الدور الثالث" />
      </div>

      <button className="btn btn-secondary" onClick={() => setVoice(!voice)} aria-pressed={voice}>
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <rect x="9" y="3" width="6" height="11" rx="3" />
          <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" />
        </svg>
        {voice ? 'تم تسجيل ملاحظة صوتية (0:07) · احذفها' : 'سجّل وصف الطريق بصوتك'}
      </button>

      <button className="btn btn-accent" disabled={!pin} onClick={() => setSent(true)}>
        أرسل موقعي
      </button>
      {!pin && <p className="small muted" style={{ textAlign: 'center' }}>ضع الدبوس أولًا لتتمكن من الإرسال.</p>}
      <GrowthFooter />
    </main>
  );
}
