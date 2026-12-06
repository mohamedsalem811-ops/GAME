import { GrowthFooter, Mark } from '@/components/brand';

/** Start page of the recipient prototypes (step 2, sample data). */
export default function TrackHome() {
  return (
    <main>
      <div className="row" style={{ justifyContent: 'center', paddingTop: 24 }}>
        <Mark size={72} />
      </div>
      <h1 style={{ textAlign: 'center' }}>وصّلي: صفحات الزبون</h1>
      <p className="muted" style={{ textAlign: 'center' }}>نماذج الخطوة 2 ببيانات تجريبية.</p>
      <a className="card" href="/p/WS-4830" style={{ color: 'inherit', textDecoration: 'none' }}>
        <strong>حدّد موقعك</strong>
        <span className="small muted">الرابط الذي يصل الزبون في رسالة SMS ليضع الدبوس.</span>
      </a>
      <a className="card" href="/t/WS-4830" style={{ color: 'inherit', textDecoration: 'none' }}>
        <strong>تتبّع طلبك</strong>
        <span className="small muted">أين السائق، ومتى يصل، وكم تجهّز نقدًا.</span>
      </a>
      <GrowthFooter />
    </main>
  );
}
