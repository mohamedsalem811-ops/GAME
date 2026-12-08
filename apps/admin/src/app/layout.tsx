import type { Metadata } from 'next';
import { isRtl, MAP_TILES_META, mapTilesFromEnv } from '@wasly/shared';
import { getT } from '@/lib/i18n';
import { IBM_Plex_Sans_Arabic } from 'next/font/google';
import './globals.css';
import { ErrorReporter } from '@/components/error-reporter';

const plex = IBM_Plex_Sans_Arabic({ subsets: ['arabic', 'latin'], weight: ['400', '600', '700'], variable: '--font-plex' });

export async function generateMetadata(): Promise<Metadata> {
  const { t } = await getT();
  return { title: t('app.admin') };
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { lang } = await getT();
  return (
    <html lang={lang} dir={isRtl(lang) ? 'rtl' : 'ltr'} className={plex.variable}>
      <head>
        <meta name={MAP_TILES_META} content={JSON.stringify(mapTilesFromEnv(process.env))} />
      </head>
      <body>
        <ErrorReporter />
        {children}
      </body>
    </html>
  );
}
