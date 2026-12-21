import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import type { ReactElement } from 'react';
import { ArabicShaper } from 'arabic-persian-reshaper';
import { BRAND_COLORS, MARK_PATHS } from '@wasly/shared';

/**
 * The parts every share card is made of: the fonts, Arabic that reads right to left on the
 * picture, the Wasly mark, and the sizes. WhatsApp link previews use "link"; WhatsApp Status
 * and Instagram stories use "story".
 */

// The app folder locally; the server's container runs from the repository root.
const fontDir = [join(process.cwd(), 'public/fonts'), join(process.cwd(), 'apps/track/public/fonts')].find((d) => existsSync(d)) ?? join(process.cwd(), 'public/fonts');
const fonts = Promise.all([readFile(join(fontDir, 'IBMPlexSansArabic_700Bold.ttf')), readFile(join(fontDir, 'IBMPlexSansArabic_400Regular.ttf'))]);

export const INK = BRAND_COLORS.ink;
export const VOLT = BRAND_COLORS.volt;
export const MUTED = '#9AA38C';
export const SOFT = '#D9DECF';
export const LINE = '#2A3322';

export const SIZES = { link: { width: 1200, height: 630 }, post: { width: 1080, height: 1080 }, story: { width: 1080, height: 1920 } } as const;
export type CardSize = keyof typeof SIZES;
export const cardSize = (req: Request): CardSize => {
  const size = new URL(req.url).searchParams.get('size');
  return size === 'story' || size === 'post' ? size : 'link';
};

export async function render(el: ReactElement, size: CardSize, maxAge = 3600) {
  const [bold, regular] = await fonts;
  return new ImageResponse(el, {
    ...SIZES[size],
    fonts: [
      { name: 'Plex', data: bold, weight: 700 },
      { name: 'Plex', data: regular, weight: 400 },
    ],
    headers: { 'cache-control': `public, max-age=${maxAge}` },
  });
}

/**
 * The engine joins nothing right to left by itself and measures unjoined letters, which
 * leaves gaps. So: join the letters first (presentation forms), then reverse the line,
 * keeping each mark (shadda, damma) with its letter. Pieces with no Arabic stay as they are.
 */
export function visual(text: string): string {
  const line = text.split(/\s+/).filter(Boolean).join(' ');
  if (!/[\u0600-\u06FF]/.test(line)) return line;
  const shaped = ArabicShaper.convertArabic(line);
  const clusters = shaped.match(/[^\u064B-\u065F\u0670][\u064B-\u065F\u0670]*/gu) ?? [];
  // Drawn left to right, a mark lands where the pen is: put it just before its letter.
  return clusters
    .reverse()
    .map((c) => c.slice(1) + c[0])
    .join('');
}

/** One run of Arabic (or of plain digits and Latin). */
export function Rtl({ text, size, color, weight = 700, spacing }: { text: string; size: number; color: string; weight?: number; spacing?: number }) {
  return <span style={{ fontSize: size, color, fontWeight: weight, lineHeight: 1.2, ...(spacing !== undefined ? { letterSpacing: spacing } : {}) }}>{visual(text)}</span>;
}

/** Arabic words and numbers mixed: each piece alone, in a row that runs from the right. */
export function Pieces({ parts, size, color, weight = 400, gap }: { parts: string[]; size: number; color: string; weight?: number; gap?: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'row-reverse', alignItems: 'baseline', columnGap: gap ?? size * 0.3 }}>
      {parts.map((p, i) => (
        <Rtl key={i} text={p} size={size} color={color} weight={weight} />
      ))}
    </div>
  );
}

/** The Wasly mark: the wheel and the road. */
export function Mark({ size, color = VOLT, hub = '#FFFFFF' }: { size: number; color?: string; hub?: string }) {
  const M = MARK_PATHS;
  return (
    <svg width={size} height={size} viewBox={M.viewBox}>
      <circle {...M.tyre} fill="none" stroke={color} strokeWidth={M.width} />
      <path d={M.road} fill="none" stroke={color} strokeWidth={M.width} strokeLinecap="round" />
      <circle {...M.hub} fill={hub} />
      <path d={M.speed} stroke={color} strokeWidth={M.speedWidth} strokeLinecap="round" />
    </svg>
  );
}

/** The mark's wheel, oversized and soft in the corner: the card's texture. */
export function Watermark({ size, bottom, color = VOLT }: { size: number; bottom: number; color?: string }) {
  return (
    <div style={{ display: 'flex', position: 'absolute', bottom, left: -size * 0.35, opacity: 0.06 }}>
      <svg width={size} height={size} viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="38" fill="none" stroke={color} strokeWidth="16" />
        <circle cx="50" cy="50" r="11" fill={color} />
      </svg>
    </div>
  );
}

export function ShopChip({ shop, dark = false, size = 30 }: { shop: string; dark?: boolean; size?: number }) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'row-reverse',
        alignItems: 'center',
        gap: size * 0.45,
        padding: `${size * 0.35}px ${size * 0.8}px`,
        borderRadius: size * 2,
        background: dark ? 'rgba(15,20,10,0.08)' : 'rgba(255,255,255,0.06)',
        border: `2px solid ${dark ? 'rgba(15,20,10,0.18)' : LINE}`,
      }}
    >
      <Shop size={size * 1.15} color={dark ? INK : VOLT} />
      <Rtl text={shop} size={size} color={dark ? INK : '#FFFFFF'} />
    </div>
  );
}

export function Check({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <path d="M4.5 12.5l5 5 10-11" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function Pin({ size, color, dot }: { size: number; color: string; dot: string }) {
  return (
    <svg width={size} height={size * 1.25} viewBox="0 0 24 30">
      <path d="M12 1C6.5 1 2 5.4 2 10.9 2 18.3 12 29 12 29s10-10.7 10-18.1C22 5.4 17.5 1 12 1z" fill={color} />
      <circle cx="12" cy="11" r="4.2" fill={dot} />
    </svg>
  );
}

export function Shop({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <path d="M3 9.5L4.6 4h14.8L21 9.5M3 9.5h18M3 9.5c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3c0 1.7 1.3 3 3 3s3-1.3 3-3M5 12.3V20h14v-7.7M10 20v-4.5h4V20" fill="none" stroke={color} strokeWidth="1.8" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

/** Filled stars, out of five. */
export function Stars({ stars, size, color = VOLT, empty = LINE }: { stars: number; size: number; color?: string; empty?: string }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'row-reverse', gap: size * 0.18 }}>
      {[1, 2, 3, 4, 5].map((i) => (
        <svg key={i} width={size} height={size} viewBox="0 0 24 24">
          <path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z" fill={i <= stars ? color : empty} />
        </svg>
      ))}
    </div>
  );
}

/**
 * The road from the shop to the door, drawn right to left as the Arabic reads: the shop at
 * the right, the door at the left, the travelled part solid, the rest dashed, a dot where the
 * parcel is now (0 to 1).
 */
export function Road({ width, progress, color, rest, dot }: { width: number; progress: number; color: string; rest: string; dot: string }) {
  const h = 40;
  const p = Math.min(1, Math.max(0, progress));
  const at = width - p * width;
  return (
    <svg width={width} height={h} viewBox={`0 0 ${width} ${h}`}>
      <line x1={0} y1={h / 2} x2={at} y2={h / 2} stroke={rest} strokeWidth={6} strokeDasharray="2 16" strokeLinecap="round" />
      <line x1={at} y1={h / 2} x2={width} y2={h / 2} stroke={color} strokeWidth={8} strokeLinecap="round" />
      {p < 1 ? <circle cx={Math.min(width - 16, Math.max(16, at))} cy={h / 2} r={16} fill={dot} stroke={color} strokeWidth={6} /> : null}
    </svg>
  );
}

/** "Wasly · instant delivery in Tripoli" and the address, at the bottom of every card. */
export function Footer({ color = MUTED, strong = '#FFFFFF', mark = VOLT, size = 30, line = LINE, stacked = false }: { color?: string; strong?: string; mark?: string; size?: number; line?: string; stacked?: boolean }) {
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: stacked ? 'column' : 'row-reverse',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: stacked ? 18 : 0,
        borderTop: `2px solid ${line}`,
        paddingTop: size,
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'row-reverse', alignItems: 'center', gap: size * 0.5 }}>
        <Mark size={size * 1.9} color={mark} hub={strong} />
        <Rtl text="وصّلي" size={size} color={strong} />
        <span style={{ fontSize: size, color }}>·</span>
        <Rtl text="توصيل فوري في طرابلس" size={size} color={color} weight={400} />
      </div>
      <span style={{ fontSize: size * 0.93, color, letterSpacing: 1 }}>wasl.com.ly</span>
    </div>
  );
}

/** Weekday, day, month, "الساعة", time, period: in Tripoli time. */
export function whenParts(iso: string, lead?: string): string[] {
  const parts = new Intl.DateTimeFormat('ar-LY-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Tripoli' }).formatToParts(new Date(iso));
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? '';
  return [lead ?? '', get('weekday'), get('day'), get('month'), 'الساعة', `${get('hour')}:${get('minute')}`, get('dayPeriod')].filter(Boolean);
}

/** "في 34 دقيقة" / "في ساعة و10 دقائق": how long it took, in plain Arabic pieces. */
export function durationParts(minutes: number): string[] {
  const m = Math.max(1, Math.round(minutes));
  const unit = (n: number) => (n === 1 ? 'دقيقة' : n === 2 ? 'دقيقتين' : n <= 10 ? 'دقائق' : 'دقيقة');
  if (m < 60) return m <= 2 ? ['في', m === 1 ? 'دقيقة' : 'دقيقتين'] : ['في', String(m), unit(m)];
  const h = Math.floor(m / 60);
  const rest = m % 60;
  const hours = h === 1 ? ['ساعة'] : h === 2 ? ['ساعتين'] : [String(h), 'ساعات'];
  return rest ? ['في', ...hours, 'و', String(rest), unit(rest)] : ['في', ...hours];
}

export const lyd = (dirhams: number) => (dirhams / 1000).toLocaleString('en-US', { maximumFractionDigits: 3 });
