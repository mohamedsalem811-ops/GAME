'use client';

import { useEffect } from 'react';
import { reportError } from '@/lib/report-error';

/** The whole page failed, layout included: a bare page with its own html and body. */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => reportError(error, true), [error]);
  return (
    <html lang="ar" dir="rtl">
      <body style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 480, margin: '15vh auto', padding: 24, textAlign: 'center' }}>
        <h1 style={{ fontSize: 22 }}>حدث خطأ غير متوقع</h1>
        <p>أُبلغ فريق وصّلي. حاول مجددًا.</p>
        <p dir="ltr" lang="en">
          <strong>Something went wrong.</strong> The Wasly team has been told. Please try again.
        </p>
        <button type="button" onClick={reset} style={{ marginTop: 16, padding: '12px 24px', fontSize: 16, borderRadius: 12, border: 0, background: '#CCF23D' }}>
          حاول مجددًا · Try again
        </button>
      </body>
    </html>
  );
}
