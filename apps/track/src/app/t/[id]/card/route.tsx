import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ImageResponse } from 'next/og';
import { ArabicShaper } from 'arabic-persian-reshaper';
import { BRAND_COLORS, MARK_PATHS } from '@wasly/shared';
import { getTrack, TOKEN_RE } from '@/lib/api';

export const dynamic = 'force-dynamic';

// The app folder locally; the server's container runs from the repository root.
const fontDir = [join(process.cwd(), 'public/fonts'), join(process.cwd(), 'apps/track/public/fonts')].find((d) => existsSync(d)) ?? join(process.cwd(), 'public/fonts');
const fonts = Promise.all([readFile(join(fontDir, 'IBMPlexSansArabic_700Bold.ttf')), readFile(join(fontDir, 'IBMPlexSansArabic_400Regular.ttf'))]);

/**
 * Arabic, right to left. The picture engine joins the letters but draws words left to right,
 * so the words go in reversed: on the picture they then read from the right.
 */
function Rtl({ text, size, color, weight = 700 }: { text: string; size: number; color: string; weight?: number }) {
  return <span style={{ fontSize: size, color, fontWeight: weight, lineHeight: 1.25 }}>{visual(text)}</span>;
}

/**
 * The engine joins nothing right to left by itself and measures unjoined letters, which
 * leaves gaps. So: join the letters first (presentation forms), then reverse the line,
 * keeping each mark (shadda, damma) with its letter. Pieces with no Arabic stay as they are.
 */
function visual(text: string): string {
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

/** Arabic words and numbers mixed: each piece alone, in a row that runs from the right. */
function Pieces({ parts, size, color, weight = 400 }: { parts: string[]; size: number; color: string; weight?: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'row-reverse', alignItems: 'baseline', columnGap: size * 0.3 }}>
      {parts.map((p, i) => (
        <Rtl key={i} text={p} size={size} color={color} weight={weight} />
      ))}
    </div>
  );
}

/** "سُلِّم", weekday, day, month, "الساعة", time, period: in Tripoli time. */
function deliveredParts(iso: string): string[] {
  const parts = new Intl.DateTimeFormat('ar-LY-u-nu-latn', { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Tripoli' }).formatToParts(new Date(iso));
  const get = (t: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === t)?.value ?? '';
  return ['سُلِّم', get('weekday'), get('day'), get('month'), 'الساعة', `${get('hour')}:${get('minute')}`, get('dayPeriod')].filter(Boolean);
}

/**
 * The "Delivered" card: what WhatsApp shows when the seller shares the tracking link after
 * delivery, and a picture the seller can post. Only once the order is delivered.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = TOKEN_RE.test(id) ? await getTrack(id) : null;
  if (!t || t.status !== 'delivered') return new Response('Not found', { status: 404 });
  const [bold, regular] = await fonts;
  const at = t.steps.find((s) => s.stage === 'delivered')?.at;
  const shop = t.shopName ?? 'وصّلي';
  const M = MARK_PATHS;
  const ink = BRAND_COLORS.ink;
  const volt = BRAND_COLORS.volt;

  return new ImageResponse(
    (
      <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', background: ink, padding: 64, fontFamily: 'Plex', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', flexDirection: 'row-reverse', alignItems: 'center', gap: 40 }}>
          <div style={{ display: 'flex', width: 150, height: 150, borderRadius: 75, background: volt, alignItems: 'center', justifyContent: 'center' }}>
            <svg width="92" height="92" viewBox="0 0 24 24">
              <path d="M4.5 12.5l5 5 10-11" fill="none" stroke={ink} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
            <Rtl text="وصل طلبك" size={92} color="#FFFFFF" />
            <Rtl text={`من ${shop}`} size={50} color={volt} />
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 10 }}>
          {at ? <Pieces parts={deliveredParts(at)} size={34} color="#D9DECF" /> : null}
          <div style={{ display: 'flex', flexDirection: 'row-reverse', alignItems: 'center', gap: 14 }}>
            <Rtl text="رقم الطلب" size={30} color="#9AA38C" weight={400} />
            <span style={{ fontSize: 30, fontWeight: 700, color: '#D9DECF' }}>{t.code}</span>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'row-reverse', alignItems: 'center', justifyContent: 'space-between', borderTop: '2px solid #2A3322', paddingTop: 28 }}>
          <div style={{ display: 'flex', flexDirection: 'row-reverse', alignItems: 'center', gap: 16 }}>
            <svg width="56" height="56" viewBox={M.viewBox}>
              <circle {...M.tyre} fill="none" stroke={volt} strokeWidth={M.width} />
              <path d={M.road} fill="none" stroke={volt} strokeWidth={M.width} strokeLinecap="round" />
              <circle {...M.hub} fill="#FFFFFF" />
              <path d={M.speed} stroke={volt} strokeWidth={M.speedWidth} strokeLinecap="round" />
            </svg>
            <Rtl text="وصّلي" size={30} color="#FFFFFF" />
            <span style={{ fontSize: 30, color: '#9AA38C' }}>·</span>
            <Rtl text="توصيل فوري في طرابلس" size={30} color="#9AA38C" weight={400} />
          </div>
          <span style={{ fontSize: 28, color: '#9AA38C' }}>wasl.com.ly</span>
        </div>
      </div>
    ),
    {
      width: 1200,
      height: 630,
      fonts: [
        { name: 'Plex', data: bold, weight: 700 },
        { name: 'Plex', data: regular, weight: 400 },
      ],
      headers: { 'cache-control': 'public, max-age=3600' },
    },
  );
}
