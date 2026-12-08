'use client';

import { useEffect } from 'react';
import { reportError } from '@/lib/report-error';

/** A page that crashed: say so in both languages, report it, and offer to try again. */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => reportError(error, true), [error]);
  return (
    <main style={{ maxWidth: 480, margin: '15vh auto', padding: 24, textAlign: 'center' }}>
      <h1 style={{ fontSize: 22 }}>حدث خطأ غير متوقع</h1>
      <p>أُبلغ فريق وصّلي. حاول مجددًا.</p>
      <p dir="ltr" lang="en" style={{ marginTop: 16 }}>
        <strong>Something went wrong.</strong> The Wasly team has been told. Please try again.
      </p>
      <button type="button" className="btn btn-primary" onClick={reset} style={{ marginTop: 16 }}>
        حاول مجددًا · Try again
      </button>
    </main>
  );
}
