import { translate } from '@wasly/shared';

/** The recipient tracking page (live map, amount to pay, chat) is built in step 4. */
export default function TrackHome() {
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 16, textAlign: 'center' }}>
      <div>
        <h1 style={{ color: '#0f766e', fontSize: 40, margin: 0 }}>{translate('ar', 'app.seller')}</h1>
        <p>{translate('ar', 'app.tagline')}</p>
        <p style={{ color: '#6b7280' }}>صفحة تتبع الطلبيات قادمة قريبًا.</p>
        <p style={{ color: '#6b7280' }} dir="ltr">Order tracking is coming soon.</p>
      </div>
    </main>
  );
}
