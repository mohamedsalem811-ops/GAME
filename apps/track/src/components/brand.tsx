import Link from 'next/link';
import { BRAND_COLORS, MARK_PATHS } from '@wasly/shared';

/** The Waw Wheel: the و of وصّلي as a wheel in motion. */
export function Mark({ size = 32, onDark }: { size?: number; onDark?: boolean }) {
  const wheel = onDark ? BRAND_COLORS.volt : BRAND_COLORS.ink;
  const touch = onDark ? BRAND_COLORS.white : BRAND_COLORS.olive;
  const M = MARK_PATHS;
  return (
    <svg width={size} height={size} viewBox={M.viewBox} aria-hidden="true">
      <circle {...M.tyre} fill="none" stroke={wheel} strokeWidth={M.width} />
      <path d={M.road} fill="none" stroke={wheel} strokeWidth={M.width} strokeLinecap="round" />
      <circle {...M.hub} fill={touch} />
      <path d={M.speed} stroke={onDark ? BRAND_COLORS.volt : touch} strokeWidth={M.speedWidth} strokeLinecap="round" />
    </svg>
  );
}

/** The seller's shop window: their name first, Wasly second. */
export function ShopHeader({ shop, initial }: { shop: string; initial: string }) {
  return (
    <header className="row between">
      <div className="row">
        <div className="avatar" style={{ background: 'var(--accent-soft)', color: 'var(--brand)' }} aria-hidden="true">
          {initial}
        </div>
        <div>
          <strong style={{ fontSize: 18 }}>{shop}</strong>
          <div className="small muted">طلبك من متجرنا</div>
        </div>
      </div>
      <div className="row small muted" style={{ gap: 4 }}>
        <span>عبر</span>
        <Mark size={24} />
        <span>وصّلي</span>
      </div>
    </header>
  );
}

/** Growth footer: every recipient is a possible seller. */
export function GrowthFooter({ home = false }: { home?: boolean }) {
  return (
    <footer className="footer-growth">
      <Mark size={36} />
      <p className="small muted">عندك متجر على فيسبوك أو إنستغرام؟ وصّل طلباتك في طرابلس مع وصّلي.</p>
      {home ? null : <Link className="btn btn-ghost" href="/">تعرّف على وصّلي</Link>}
    </footer>
  );
}

/** The road line, the same as in the apps. Runs right to left in Arabic. */
export function RoadLine({ progress, stops }: { progress: number; stops: string[] }) {
  const p = Math.max(0, Math.min(1, progress));
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(p * 100)} aria-label="تقدم الطلب" style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
      <div style={{ position: 'relative', height: 40, display: 'flex', alignItems: 'center' }}>
        <div style={{ height: 6, borderRadius: 3, background: 'rgba(255,255,255,.25)', width: '100%', display: 'flex' }}>
          <div style={{ width: `${p * 100}%`, background: BRAND_COLORS.volt, borderRadius: 3 }} />
        </div>
        {p < 1 && (
          <div
            style={{
              position: 'absolute', insetInlineStart: `calc(${p * 100}% - 18px)`, width: 36, height: 36, borderRadius: 18,
              background: BRAND_COLORS.volt, border: `3px solid ${BRAND_COLORS.ink}`, display: 'grid', placeItems: 'center',
            }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke={BRAND_COLORS.ink} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" style={{ transform: 'scaleX(-1)' }} aria-hidden="true">
              <circle cx="6" cy="17" r="2.8" />
              <circle cx="18" cy="17" r="2.8" />
              <path d="M6 17h6.5l3-7.5H19M15.5 9.5L14 5.5h-2.5M9 13h4" />
            </svg>
          </div>
        )}
        <svg width="24" height="24" viewBox="0 0 24 24" style={{ position: 'absolute', insetInlineEnd: -4 }} aria-hidden="true">
          <path d="M12 21s-7-6.2-7-12a7 7 0 0 1 14 0c0 5.8-7 12-7 12z" fill={BRAND_COLORS.volt} />
          <circle cx="12" cy="9" r="2.5" fill={BRAND_COLORS.ink} />
        </svg>
      </div>
      <div className="row between small" style={{ color: '#c8d0b8' }}>
        {stops.map((s) => (
          <span key={s}>{s}</span>
        ))}
      </div>
    </div>
  );
}
