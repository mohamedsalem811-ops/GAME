import Link from 'next/link';
import { GrowthFooter, Mark } from '@/components/brand';
import { SHOW_PROTOTYPES } from '@/lib/proto';

export const dynamic = 'force-dynamic';

/** What someone sees who opens the customer site without a link: what Wasly is. */
export default function TrackHome() {
  return (
    <main>
      <div className="row" style={{ justifyContent: 'center', paddingTop: 24 }}>
        <Mark size={72} />
      </div>
      <h1 style={{ textAlign: 'center' }}>وصّلي: توصيل سريع في طرابلس</h1>
      <section className="card">
        <strong>وصلك رابط من متجر؟</strong>
        <p className="small muted">افتح الرابط كما وصلك في الرسالة لتحدد موقعك أو تتابع طلبك. إن لم يعمل، اطلب من المتجر أن يرسله من جديد.</p>
      </section>
      <section className="card">
        <strong>عندك متجر على فيسبوك أو إنستغرام؟</strong>
        <p className="small muted">وصّلي يأخذ طلباتك من باب متجرك إلى زبونك في طرابلس، ويجمع ثمنها نقدًا ويحوّله لك. تطبيق التجار قريبًا على Google Play.</p>
      </section>
      {SHOW_PROTOTYPES ? (
        <section className="card">
          <strong>نماذج الخطوة 2 (بيانات تجريبية)</strong>
          <Link href="/p/WS-4830">حدّد موقعك</Link>
          <Link href="/t/WS-4830">تتبّع طلبك</Link>
        </section>
      ) : null}
      <GrowthFooter home />
      <nav className="legal-nav small" style={{ justifyContent: 'center' }}>
        <Link href="/privacy">سياسة الخصوصية</Link>
        <Link href="/terms">الشروط</Link>
        <Link href="/privacy?lang=en" hrefLang="en">Privacy policy</Link>
      </nav>
    </main>
  );
}
