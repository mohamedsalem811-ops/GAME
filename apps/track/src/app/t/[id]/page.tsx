import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { GrowthFooter, ShopHeader } from '@/components/brand';
import { getTrack, TOKEN_RE } from '@/lib/api';
import { PROTO_ID, SHOW_PROTOTYPES } from '@/lib/proto';
import { LiveTrackPage } from './live-track';
import { TrackPage } from './track-page';

export const dynamic = 'force-dynamic';

/** What WhatsApp and SMS apps show when the link is shared: the shop's name, not a bare address. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const t = TOKEN_RE.test(id) ? await getTrack(id) : null;
  const shop = t?.shopName ?? 'وصّلي';
  // Delivered: the link shows the "Delivered" card, for the seller to share.
  const delivered = t?.status === 'delivered';
  const live = !!t && ['finding_driver', 'to_pickup', 'on_the_way', 'arrived'].includes(t.stage);
  const title = delivered ? `وصل طلبك من ${shop}` : t ? `طلبك من ${shop} مع وصّلي` : 'تتبّع طلبك مع وصّلي';
  const description = delivered ? 'شكرًا لطلبك. وصّلي: توصيل فوري في طرابلس.' : 'تابع السائق على الخريطة واعرف متى يصل طلبك.';
  // The stage in the address: WhatsApp keeps one picture per address, and each stage has its own card.
  const image = delivered || live ? `/t/${id}/card?s=${t!.stage}` : '/og.png';
  return { title, description, openGraph: { title, description, siteName: 'وصّلي', locale: 'ar_LY', type: 'website', images: [{ url: image, width: 1200, height: 630 }] }, robots: { index: false } };
}

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Sample ids (WS-1042) open the step 2 prototype, only where prototypes are switched on.
  if (SHOW_PROTOTYPES && PROTO_ID.test(id)) return <TrackPage id={id} />;
  const t = TOKEN_RE.test(id) ? await getTrack(id) : null;
  if (!t) {
    return (
      <main>
        <ShopHeader shop="وصّلي" initial="و" />
        <section className="card">
          <h1>هذا الرابط لا يعمل</h1>
          <p className="muted">تأكد أنك نسخت الرابط كاملًا، أو تواصل مع المتجر الذي أرسله لك.</p>
        </section>
        <GrowthFooter />
      </main>
    );
  }
  // No pin yet: the recipient drops it first.
  if (t.pinToken) redirect(`/p/${t.pinToken}`);
  return <LiveTrackPage token={id} initial={t} />;
}
