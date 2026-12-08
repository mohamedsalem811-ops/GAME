import type { Metadata, Viewport } from 'next';
import { IBM_Plex_Sans_Arabic } from 'next/font/google';
import { MAP_TILES_META, mapTilesFromEnv } from '@wasly/shared';
import './globals.css';
import { ErrorReporter } from '@/components/error-reporter';

const plex = IBM_Plex_Sans_Arabic({ subsets: ['arabic', 'latin'], weight: ['400', '600', '700'], variable: '--font-plex' });

// Link previews need full addresses for their images.
export const metadata: Metadata = { title: 'وصّلي | Wasly', metadataBase: new URL(process.env.PUBLIC_TRACK_URL ?? 'http://localhost:3001') };
export const viewport: Viewport = { themeColor: '#12160F', width: 'device-width', initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ar" dir="rtl" className={plex.variable}>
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
