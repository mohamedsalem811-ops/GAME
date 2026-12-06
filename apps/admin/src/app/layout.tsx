import type { Metadata } from 'next';
import { isRtl } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t('app.admin') };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { lang } = await getT();
  return (
    <html lang={lang} dir={isRtl(lang) ? 'rtl' : 'ltr'}>
      <body>{children}</body>
    </html>
  );
}
