import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'وصّلي | Wasly' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl">
      <body style={{ margin: 0, fontFamily: "'Segoe UI', 'Noto Sans Arabic', Tahoma, Arial, sans-serif", background: '#f6f7f8', color: '#1f2937' }}>
        {children}
      </body>
    </html>
  );
}
