import type { TrackView } from '@wasly/shared';
import { getTrack, TOKEN_RE } from '@/lib/api';
import { cardSize, CardSize, Check, durationParts, Footer, INK, LINE, lyd, MUTED, Pieces, render, Road, Rtl, Shop, SOFT, Stars, VOLT, whenParts } from '@/lib/card-kit';

export const dynamic = 'force-dynamic';

/** Above this, "delivered in…" is not something to show off: the card says when instead. */
const BRAG_MINUTES = 120;

/**
 * The picture behind the tracking link: what WhatsApp shows when it is shared, and a picture
 * the seller can post. Delivered: the "Delivered" card. Before that: the "On the way" card.
 * `?size=story` gives the tall one for WhatsApp Status and Instagram stories.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const t = TOKEN_RE.test(id) ? await getTrack(id) : null;
  if (!t) return new Response('Not found', { status: 404 });
  const size = cardSize(req);
  if (t.status === 'delivered') return render(size === 'story' ? <DeliveredStory t={t} /> : <DeliveredLink t={t} />, size);
  if (['finding_driver', 'to_pickup', 'on_the_way', 'arrived'].includes(t.stage)) return render(<OnTheWay t={t} size={size} />, size, 300);
  return new Response('Not found', { status: 404 });
}

function took(t: TrackView): number | null {
  const times = t.steps.map((s) => Date.parse(s.at)).filter((n) => Number.isFinite(n));
  const done = t.steps.find((s) => s.stage === 'delivered')?.at;
  if (!done || !times.length) return null;
  const minutes = (Date.parse(done) - Math.min(...times)) / 60_000;
  return minutes > 0 && minutes <= BRAG_MINUTES ? minutes : null;
}

/** The mark's wheel, oversized and soft in the corner: the card's texture. */
function Watermark({ size, bottom, color = VOLT }: { size: number; bottom: number; color?: string }) {
  return (
    <div style={{ display: 'flex', position: 'absolute', bottom, left: -size * 0.35, opacity: 0.06 }}>
      <svg width={size} height={size} viewBox="0 0 100 100">
        <circle cx="50" cy="50" r="38" fill="none" stroke={color} strokeWidth="16" />
        <circle cx="50" cy="50" r="11" fill={color} />
      </svg>
    </div>
  );
}

function ShopChip({ shop, dark = false, size = 30 }: { shop: string; dark?: boolean; size?: number }) {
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

/* ---- Delivered ---- */

function DeliveredLink({ t }: { t: TrackView }) {
  const shop = t.shopName ?? 'وصّلي';
  const at = t.steps.find((s) => s.stage === 'delivered')?.at;
  const minutes = took(t);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%', height: '100%', background: INK, padding: '54px 64px 48px', fontFamily: 'Plex', position: 'relative' }}>
      <Watermark size={520} bottom={-150} />
      <div style={{ display: 'flex', flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <ShopChip shop={shop} />
        {/* The stamp: tilted, like the one at the counter. */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '10px 24px', border: `4px solid ${VOLT}`, borderRadius: 16, transform: 'rotate(-7deg)', marginTop: 6 }}>
          <Check size={34} color={VOLT} />
          <Rtl text="سُلِّم" size={34} color={VOLT} />
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'row-reverse', alignItems: 'center', gap: 34, marginTop: 30 }}>
        <div style={{ display: 'flex', width: 132, height: 132, borderRadius: 66, background: VOLT, alignItems: 'center', justifyContent: 'center' }}>
          <Check size={82} color={INK} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 6 }}>
          <Rtl text="وصل طلبك" size={104} color="#FFFFFF" />
          <Pieces parts={['طلب', t.code, 'بين يديك الآن']} size={34} color={SOFT} />
        </div>
      </div>

      {/* The road, travelled all the way, with how long it took above it. */}
      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 30, gap: 8 }}>
        <div style={{ display: 'flex', flexDirection: 'row-reverse', alignItems: 'center', gap: 18 }}>
          <Shop size={44} color={VOLT} />
          <Road width={880} progress={1} color={VOLT} rest={LINE} dot={INK} />
          <div style={{ display: 'flex', width: 52, height: 52, borderRadius: 26, background: VOLT, alignItems: 'center', justifyContent: 'center' }}>
            <Check size={32} color={INK} />
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'row-reverse', justifyContent: 'space-between', alignItems: 'center' }}>
          {at ? <Pieces parts={whenParts(at)} size={28} color={MUTED} /> : <span />}
          <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
            {minutes ? (
              <div style={{ display: 'flex', background: VOLT, borderRadius: 40, padding: '6px 22px' }}>
                <Pieces parts={['وصل', ...durationParts(minutes)]} size={30} color={INK} weight={700} />
              </div>
            ) : null}
            {t.rating ? <Stars stars={t.rating.stars} size={30} /> : null}
          </div>
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 'auto' }}>
        <Footer size={28} />
      </div>
    </div>
  );
}

function DeliveredStory({ t }: { t: TrackView }) {
  const shop = t.shopName ?? 'وصّلي';
  const at = t.steps.find((s) => s.stage === 'delivered')?.at;
  const minutes = took(t);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', width: '100%', height: '100%', background: INK, padding: '110px 80px 90px', fontFamily: 'Plex', position: 'relative' }}>
      <Watermark size={900} bottom={-260} />
      <ShopChip shop={shop} size={40} />
      <div style={{ display: 'flex', width: 330, height: 330, borderRadius: 165, background: VOLT, alignItems: 'center', justifyContent: 'center', marginTop: 150 }}>
        <Check size={210} color={INK} />
      </div>
      <div style={{ display: 'flex', marginTop: 70 }}>
        <Rtl text="وصل طلبك" size={150} color="#FFFFFF" />
      </div>
      <Pieces parts={['طلب', t.code, 'بين يديك الآن']} size={46} color={SOFT} />
      {minutes ? (
        <div style={{ display: 'flex', background: VOLT, borderRadius: 60, padding: '14px 44px', marginTop: 70, transform: 'rotate(-3deg)' }}>
          <Pieces parts={['وصل', ...durationParts(minutes)]} size={54} color={INK} weight={700} />
        </div>
      ) : null}
      <div style={{ display: 'flex', flexDirection: 'row-reverse', alignItems: 'center', gap: 22, marginTop: 80 }}>
        <Shop size={60} color={VOLT} />
        <Road width={640} progress={1} color={VOLT} rest={LINE} dot={INK} />
        <div style={{ display: 'flex', width: 70, height: 70, borderRadius: 35, background: VOLT, alignItems: 'center', justifyContent: 'center' }}>
          <Check size={44} color={INK} />
        </div>
      </div>
      {at ? (
        <div style={{ display: 'flex', marginTop: 40 }}>
          <Pieces parts={whenParts(at)} size={38} color={MUTED} />
        </div>
      ) : null}
      {t.rating ? (
        <div style={{ display: 'flex', marginTop: 40 }}>
          <Stars stars={t.rating.stars} size={60} />
        </div>
      ) : null}
      <div style={{ display: 'flex', flexDirection: 'column', marginTop: 'auto', width: '100%' }}>
        <Footer size={34} stacked />
      </div>
    </div>
  );
}

/* ---- On the way: the same link shared before delivery ---- */

const STAGE_TITLE: Record<string, string> = {
  finding_driver: 'طلبك يتجهّز للتوصيل',
  to_pickup: 'السائق في طريقه للمتجر',
  on_the_way: 'طلبك في الطريق إليك',
  arrived: 'السائق عند بابك',
};

function OnTheWay({ t, size }: { t: TrackView; size: CardSize }) {
  const shop = t.shopName ?? 'وصّلي';
  const story = size === 'story';
  const s = story ? 1.35 : 1;
  const progress = t.stage === 'arrived' ? 1 : t.stage === 'on_the_way' ? Math.max(0.35, t.progress) : t.stage === 'to_pickup' ? 0.12 : 0.04;
  const cash = t.paymentMethod === 'cash' && t.toPay ? lyd(t.toPay) : null;
  const vehicle = t.driver?.vehicleType === 'car' ? 'سيارة' : t.driver?.vehicleType ? 'دراجة نارية' : null;
  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        alignItems: story ? 'center' : 'stretch',
        width: '100%',
        height: '100%',
        background: VOLT,
        padding: story ? '110px 80px 90px' : '54px 64px 48px',
        fontFamily: 'Plex',
        position: 'relative',
      }}
    >
      <Watermark size={story ? 900 : 520} bottom={story ? -260 : -150} color={INK} />
      <div style={{ display: 'flex', flexDirection: 'row-reverse', justifyContent: story ? 'center' : 'space-between', alignItems: 'center' }}>
        <ShopChip shop={shop} dark size={30 * s} />
        {story ? null : <Pieces parts={['رقم الطلب', t.code]} size={28} color="rgba(15,20,10,0.6)" />}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, justifyContent: 'center', alignItems: story ? 'center' : 'stretch' }}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: story ? 'center' : 'flex-end', gap: 16 * s }}>
        <Rtl text={STAGE_TITLE[t.stage] ?? 'طلبك مع وصّلي'} size={(story ? 104 : 86)} color={INK} />
        <Rtl text="تابع السائق على الخريطة لحظة بلحظة" size={34 * s} color="rgba(15,20,10,0.7)" weight={400} />
      </div>

      <div style={{ display: 'flex', flexDirection: 'row-reverse', alignItems: 'center', gap: 18 * s, marginTop: story ? 110 : 34 }}>
        <Shop size={44 * s} color={INK} />
        <Road width={story ? 640 : 880} progress={progress} color={INK} rest="rgba(15,20,10,0.35)" dot={VOLT} />
        <svg width={50 * s} height={50 * s} viewBox="0 0 24 24">
          <path d="M3.5 11L12 4l8.5 7M6 9.5V20h12V9.5M10 20v-5h4v5" fill="none" stroke={INK} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
        </svg>
      </div>

      <div style={{ display: 'flex', flexDirection: story ? 'column' : 'row-reverse', alignItems: 'center', justifyContent: 'space-between', gap: 24, marginTop: story ? 80 : 26 }}>
        {t.driver?.firstName ? (
          <Pieces parts={['السائق', t.driver.firstName, ...(vehicle ? ['·', vehicle] : [])]} size={32 * s} color={INK} weight={700} />
        ) : (
          <Rtl text="أقرب سائق يستلم من المتجر" size={32 * s} color={INK} />
        )}
        {cash ? (
          <div style={{ display: 'flex', background: INK, borderRadius: 40, padding: `${8 * s}px ${24 * s}px` }}>
            <Pieces parts={['جهّز', cash, 'د.ل']} size={32 * s} color={VOLT} weight={700} />
          </div>
        ) : null}
        {story ? <Pieces parts={['رقم الطلب', t.code]} size={34} color="rgba(15,20,10,0.6)" /> : null}
      </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>
        <Footer size={story ? 34 : 28} color="rgba(15,20,10,0.65)" strong={INK} mark={INK} line="rgba(15,20,10,0.18)" stacked={story} />
      </div>
    </div>
  );
}
