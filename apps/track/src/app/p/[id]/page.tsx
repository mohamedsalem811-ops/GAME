import { GrowthFooter, ShopHeader } from '@/components/brand';
import { getLocate, TOKEN_RE } from '@/lib/api';
import { PROTO_ID, SHOW_PROTOTYPES } from '@/lib/proto';
import { LivePinPage } from './live-pin';
import { PinPage } from './pin-page';

export const dynamic = 'force-dynamic';

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Sample ids (WS-1042) open the step 2 prototype, only where prototypes are switched on.
  if (SHOW_PROTOTYPES && PROTO_ID.test(id)) return <PinPage id={id} />;
  const info = TOKEN_RE.test(id) ? await getLocate(id) : null;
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
  return <LivePinPage token={id} info={info} />;
}
