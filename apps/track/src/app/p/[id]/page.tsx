import type { Metadata } from 'next';
import { GrowthFooter, ShopHeader } from '@/components/brand';
import { getLocate, TOKEN_RE } from '@/lib/api';
import { PROTO_ID, SHOW_PROTOTYPES } from '@/lib/proto';
import { LivePinPage } from './live-pin';
import { PinPage } from './pin-page';

export const dynamic = 'force-dynamic';

/** What WhatsApp shows when the seller sends this link: who it is from and what to do. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const info = TOKEN_RE.test(id) ? await getLocate(id) : null;
  const shop = info?.shopName ?? 'وصّلي';
  const waiting = info?.status === 'awaiting_location';
  const title = waiting ? (info!.canConfirm ? `طلبك من ${shop} جاهز للتوصيل` : `${shop} يحتاج موقعك لتوصيل طلبك`) : 'وصّلي';
  const description = waiting ? (info!.canConfirm ? 'أكّد أنك جاهز، أو حدّد موقعك بلمسة.' : 'حدّد موقعك على الخريطة بلمسة، وسائق وصّلي في الطريق.') : 'توصيل فوري في طرابلس.';
  const image = waiting ? `/p/${id}/card?c=${info!.canConfirm ? 1 : 0}` : '/og.png';
  return { title, description, openGraph: { title, description, siteName: 'وصّلي', locale: 'ar_LY', type: 'website', images: [{ url: image, width: 1200, height: 630 }] }, robots: { index: false } };
}

export default async function Page({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ k?: string }> }) {
  const { id } = await params;
  // Wasly's own text carries a key: only with it can saved places be used or kept.
  const k = typeof (await searchParams).k === 'string' ? (await searchParams).k : undefined;
  // Sample ids (WS-1042) open the step 2 prototype, only where prototypes are switched on.
  if (SHOW_PROTOTYPES && PROTO_ID.test(id)) return <PinPage id={id} />;
  const info = TOKEN_RE.test(id) ? await getLocate(id, k) : null;
  if (!info) {
    return (
      <main>
        <ShopHeader shop="وصّلي" initial="و" />
        <section className="card">
          <h1>هذا الرابط لم يعد يعمل</h1>
          <p className="muted">ربما أُلغي الطلب أو وصل. تواصل مع المتجر الذي أرسل لك الرابط.</p>
        </section>
        <GrowthFooter />
      </main>
    );
  }
  return <LivePinPage token={id} info={info} k={info.canSave || info.places?.length ? k : undefined} />;
}
