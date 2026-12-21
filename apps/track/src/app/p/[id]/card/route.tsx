import { getLocate, TOKEN_RE } from '@/lib/api';
import { cardSize, Footer, INK, LINE, lyd, MUTED, Pieces, Pin, render, Rtl, Shop, SOFT, VOLT } from '@/lib/card-kit';

export const dynamic = 'force-dynamic';

/**
 * The picture behind the "send your location" link: WhatsApp shows it when the seller sends
 * the link, so the customer sees at once who it is from, what to do, and what to prepare.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const info = TOKEN_RE.test(id) ? await getLocate(id) : null;
  if (!info || info.status !== 'awaiting_location') return new Response('Not found', { status: 404 });
  const size = cardSize(req);
  const story = size === 'story';
  const s = story ? 1.35 : 1;
  const shop = info.shopName ?? 'وصّلي';
  const confirm = !!info.canConfirm;
  const cash = info.paymentMethod === 'cash' && info.toPay ? lyd(info.toPay) : null;
  const title = confirm ? 'طلبك جاهز للتوصيل' : 'وين نوصّل طلبك؟';
  const sub = confirm ? 'اضغط الرابط وأكّد أنك جاهز، أو حدّد موقعك بالضبط' : 'اضغط الرابط وحدّد موقعك على الخريطة بلمسة';
  return render(
    <div
      style={{
        display: 'flex',
        flexDirection: story ? 'column' : 'row-reverse',
        alignItems: story ? 'center' : 'stretch',
        width: '100%',
        height: '100%',
        background: INK,
        fontFamily: 'Plex',
      }}
    >
      {/* A map-like panel with the pin dropping in. */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          width: story ? '100%' : 420,
          height: story ? 940 : '100%',
          background: '#1B2314',
          position: 'relative',
        }}
      >
        <svg width={story ? 1080 : 420} height={story ? 940 : 630} viewBox="0 0 420 630" preserveAspectRatio="xMidYMid slice" style={{ position: 'absolute', top: 0, left: 0 }}>
          <path d="M-20 140 C120 120 180 220 440 180" stroke={LINE} strokeWidth="22" fill="none" />
          <path d="M60 -20 C90 200 40 380 120 660" stroke={LINE} strokeWidth="16" fill="none" />
          <path d="M-20 470 C140 430 260 520 440 440" stroke={LINE} strokeWidth="26" fill="none" />
          <path d="M300 -20 C280 160 340 360 290 660" stroke={LINE} strokeWidth="12" fill="none" />
          <circle cx="210" cy="345" r="120" fill="none" stroke={VOLT} strokeOpacity="0.18" strokeWidth="3" />
          <circle cx="210" cy="345" r="70" fill="none" stroke={VOLT} strokeOpacity="0.35" strokeWidth="3" />
          <ellipse cx="210" cy="345" rx="34" ry="10" fill="#000" fillOpacity="0.35" />
        </svg>
        <div style={{ display: 'flex', marginBottom: 90 * s }}>
          <Pin size={130 * s} color={VOLT} dot={INK} />
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, alignItems: story ? 'center' : 'flex-end', padding: story ? '70px 80px 90px' : '54px 60px 48px', ...(story ? { width: '100%' } : {}) }}>
        <div style={{ display: 'flex', flexDirection: 'row-reverse', alignItems: 'center', gap: 14 * s }}>
          <Shop size={36 * s} color={VOLT} />
          <Pieces parts={['من', shop]} size={32 * s} color="#FFFFFF" weight={700} />
        </div>
        <div style={{ display: 'flex', marginTop: 34 * s }}>
          <Rtl text={title} size={story ? 100 : 70} color="#FFFFFF" />
        </div>
        <div style={{ display: 'flex', marginTop: 16 * s, maxWidth: story ? 900 : 640, justifyContent: story ? 'center' : 'flex-end' }}>
          <Rtl text={sub} size={30 * s} color={SOFT} weight={400} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'row-reverse', gap: 16, marginTop: 34 * s, flexWrap: 'wrap', justifyContent: story ? 'center' : 'flex-start' }}>
          {info.area || info.landmark ? (
            <div style={{ display: 'flex', border: `2px solid ${LINE}`, borderRadius: 40, padding: `${8 * s}px ${22 * s}px` }}>
              <Rtl text={[info.area, info.landmark].filter(Boolean).join(' · ')} size={28 * s} color={SOFT} weight={400} />
            </div>
          ) : null}
          {cash ? (
            <div style={{ display: 'flex', background: VOLT, borderRadius: 40, padding: `${8 * s}px ${22 * s}px` }}>
              <Pieces parts={['جهّز', cash, 'د.ل']} size={28 * s} color={INK} weight={700} />
            </div>
          ) : null}
        </div>
        <div style={{ display: 'flex', marginTop: 18 }}>
          <Pieces parts={['رقم الطلب', info.code]} size={26 * s} color={MUTED} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', marginTop: 'auto', width: '100%' }}>
          <Footer size={story ? 32 : 24} stacked={story} />
        </div>
      </div>
    </div>,
    size,
    300,
  );
}
