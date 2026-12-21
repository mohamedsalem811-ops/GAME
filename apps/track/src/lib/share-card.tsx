import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cardPath, cardTitle, monthName, type CardView, type ShopMonth } from '@wasly/shared';
import { GrowthFooter } from '@/components/brand';
import { getCard } from './api';
import { cardSize, CardSize, Check, Footer, INK, LINE, MUTED, Pieces, render, Rtl, ShopChip, SOFT, VOLT, Watermark } from './card-kit';

/**
 * The shop's month card and the milestone cards of shops (/s/…) and drivers (/d/…): the picture
 * and the small page around it that WhatsApp previews. Nothing about any customer is on them.
 */

const side = (c: CardView) => (c.kind.startsWith('shop') ? 's' : 'd');

/** `letter` is the part of the address the card was opened under: a driver's card is not under /s. */
export async function cardImage(req: Request, id: string, letter: 's' | 'd') {
  const c = await getCard(id);
  if (!c || side(c) !== letter) return new Response('Not found', { status: 404 });
  const size = cardSize(req);
  // Short: the driver may change how their name shows.
  return render(c.month ? <Month c={c} m={c.month} size={size} /> : <Milestone c={c} size={size} />, size, 60);
}

export async function cardMetadata(id: string, letter: 's' | 'd'): Promise<Metadata> {
  const c = await getCard(id);
  if (!c || side(c) !== letter) return { robots: { index: false } };
  const title = `${cardTitle(c, 'ar')} · ${c.name}`;
  const description = 'مع وصّلي: توصيل فوري في طرابلس.';
  return { title, description, openGraph: { title, description, siteName: 'وصّلي', locale: 'ar_LY', type: 'website', images: [{ url: `${cardPath(c)}/card`, width: 1200, height: 630 }] }, robots: { index: false } };
}

export async function CardPage({ id, letter }: { id: string; letter: 's' | 'd' }) {
  const c = await getCard(id);
  if (!c || side(c) !== letter) notFound();
  const title = cardTitle(c, 'ar');
  const picture = `${cardPath(c)}/card?size=post`;
  return (
    <main>
      <section className="card">
        <h1>{title}</h1>
        <p className="muted">{c.name}</p>
        <img src={picture} alt={`${title}، ${c.name}`} width={1080} height={1080} style={{ width: '100%', height: 'auto', borderRadius: 16, display: 'block' }} />
        <p>
          <a href={picture} download="wasly-card.png">نزّل الصورة</a> · <a href={`${cardPath(c)}/card?size=story`} download="wasly-story.png">نزّلها للحالة</a>
        </p>
      </section>
      <GrowthFooter />
    </main>
  );
}

const pad = { link: '46px 64px 42px', post: '64px 72px 56px', story: '120px 80px 90px' } as const;

/* ---- The month ---- */

function Stat({ value, unit, label, s }: { value: string; unit?: string; label: string; s: number }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1, gap: 4 * s, padding: `${16 * s}px ${8 * s}px`, borderRadius: 24 * s, background: 'rgba(255,255,255,0.06)', border: `2px solid ${LINE}` }}>
      <Pieces parts={unit ? [value, unit] : [value]} size={46 * s} color="#FFFFFF" weight={700} />
      <Rtl text={label} size={24 * s} color={MUTED} weight={400} />
    </div>
  );
}

/** Only a rise is shown on the picture: the shop sees the full comparison in its app. */
const rise = (m: ShopMonth) => (m.change !== null && m.change > 0 ? `+${m.change}%` : null);
const unit = (n: number) => (n % 100 >= 3 && n % 100 <= 10 ? 'توصيلات' : 'توصيلة');

function Month({ c, m, size }: { c: CardView; m: ShopMonth; size: CardSize }) {
  const link = size === 'link';
  const s = size === 'story' ? 1.35 : link ? 0.95 : 1.05;
  const [month, year] = monthName(c.period, 'ar').split(' ');
  const up = rise(m);
  const stats = [
    m.onTime !== null ? { value: `${m.onTime}%`, label: 'في الموعد' } : null,
    m.minutes !== null ? { value: String(m.minutes), unit: m.minutes >= 3 && m.minutes <= 10 ? 'دقائق' : 'دقيقة', label: 'متوسط التوصيل' } : null,
    m.stars !== null ? { value: m.stars.toFixed(1), unit: 'من 5', label: 'تقييم الزبائن' } : null,
  ].filter((x) => x !== null);
  const hero = (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: link ? 'flex-end' : 'center' }}>
      <div style={{ display: 'flex', flexDirection: 'row-reverse', alignItems: 'baseline', gap: 20 * s }}>
        <span style={{ fontSize: (link ? 138 : size === 'story' ? 210 : 190) * (link ? 1 : 1.2), fontWeight: 700, color: VOLT, lineHeight: 1 }}>{String(m.deliveries)}</span>
        <Rtl text={unit(m.deliveries)} size={56 * s} color="#FFFFFF" />
      </div>
      {up ? (
        <div style={{ display: 'flex', background: VOLT, borderRadius: 40 * s, padding: `${6 * s}px ${24 * s}px`, marginTop: 14 * s }}>
          <Pieces parts={[up, 'عن الشهر الماضي']} size={30 * s} color={INK} weight={700} />
        </div>
      ) : null}
    </div>
  );
  const areas = m.areas.length ? (
    <div style={{ display: 'flex', flexDirection: 'row-reverse', alignItems: 'center', justifyContent: link ? 'flex-start' : 'center', flexWrap: 'wrap', gap: 14 * s }}>
      <Rtl text="أكثر المناطق" size={28 * s} color={MUTED} weight={400} />
      {m.areas.map((a) => (
        <div key={a.nameAr} style={{ display: 'flex', borderRadius: 40, border: `2px solid ${VOLT}`, padding: `${4 * s}px ${20 * s}px` }}>
          <Rtl text={a.nameAr} size={28 * s} color="#FFFFFF" />
        </div>
      ))}
    </div>
  ) : null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', background: INK, padding: pad[size], fontFamily: 'Plex', position: 'relative' }}>
      <Watermark size={link ? 520 : 900} bottom={link ? -150 : -260} />
      <div style={{ display: 'flex', flexDirection: size === 'story' ? 'column' : 'row-reverse', justifyContent: 'space-between', alignItems: 'center', gap: 28 }}>
        <ShopChip shop={c.name} size={30 * s} />
        <Pieces parts={['شهر', month, year]} size={34 * s} color={SOFT} weight={700} />
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'center', gap: (link ? 16 : 40) * s }}>
        {hero}
        {stats.length ? (
          <div style={{ display: 'flex', flexDirection: 'row-reverse', gap: 18 * s }}>
            {stats.map((x) => (
              <Stat key={x.label} {...x} s={link ? 0.82 : s} />
            ))}
          </div>
        ) : null}
        {areas}
      </div>
      <Footer size={size === 'story' ? 34 : link ? 24 : 28} stacked={size === 'story'} />
    </div>
  );
}

/* ---- Milestones ---- */

function Star({ size, color }: { size: number; color: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24">
      <path d="M12 2.5l2.9 6.1 6.6.8-4.9 4.6 1.3 6.6L12 17.3l-5.9 3.3 1.3-6.6L2.5 9.4l6.6-.8z" fill={color} />
    </svg>
  );
}

const LINE_FOR: Record<string, string> = {
  shop_count: 'وصلت لزبائننا مع وصّلي',
  driver_count: 'أوصلتها مع وصّلي',
  driver_star_week: 'كل زبون أعطاني 5 من 5',
  driver_clean_month: 'شهر كامل من الالتزام',
};

function Milestone({ c, size }: { c: CardView; size: CardSize }) {
  const link = size === 'link';
  const s = size === 'story' ? 1.35 : link ? 0.9 : 1.1;
  const first = c.count === 1;
  const big = c.count && !first ? c.count.toLocaleString('en-US') : null;
  const disc = 260 * s;
  const words = c.kind === 'driver_star_week' ? 'أسبوع النجوم الخمس' : c.kind === 'driver_clean_month' ? 'شهر بدون إلغاء' : first ? 'أول توصيلة' : unit(c.count ?? 0);
  const [m, y] = monthName(c.earnedAt.slice(0, 7), 'ar').split(' ');
  const when = c.kind === 'driver_clean_month' ? monthName(c.period, 'ar').split(' ') : [m, y];
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', background: VOLT, padding: pad[size], fontFamily: 'Plex', position: 'relative' }}>
      <Watermark size={link ? 520 : 900} bottom={link ? -150 : -260} color={INK} />
      <div style={{ display: 'flex', flexDirection: link ? 'row-reverse' : 'column', flex: 1, alignItems: 'center', justifyContent: 'center', gap: (big && !link ? 14 : 44) * s }}>
        {big ? (
          <span style={{ fontSize: link ? 230 : size === 'story' ? 320 : 290, fontWeight: 700, color: INK, lineHeight: 1 }}>{big}</span>
        ) : (
          <div style={{ display: 'flex', width: disc, height: disc, borderRadius: disc / 2, background: INK, alignItems: 'center', justifyContent: 'center' }}>
            {c.kind === 'driver_star_week' ? <Star size={disc * 0.62} color={VOLT} /> : <Check size={disc * 0.6} color={VOLT} />}
          </div>
        )}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: link ? 'flex-end' : 'center', gap: 10 * s }}>
          <Rtl text={words} size={(big ? 84 : 76) * s} color={INK} />
          <Rtl text={LINE_FOR[c.kind] ?? ''} size={36 * s} color="rgba(15,20,10,0.7)" weight={400} />
          <div style={{ display: 'flex', marginTop: 20 * s, background: INK, borderRadius: 60, padding: `${12 * s}px ${36 * s}px` }}>
            <Rtl text={c.name} size={42 * s} color={VOLT} />
          </div>
          <Pieces parts={when} size={28 * s} color="rgba(15,20,10,0.65)" />
        </div>
      </div>
      <Footer size={size === 'story' ? 34 : link ? 24 : 28} color="rgba(15,20,10,0.65)" strong={INK} mark={INK} line="rgba(15,20,10,0.18)" stacked={size === 'story'} />
    </div>
  );
}
