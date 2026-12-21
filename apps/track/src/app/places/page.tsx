import type { Metadata } from 'next';
import { TOKEN_RE } from '@/lib/api';
import { MyPlaces } from './my-places';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'مواقعي · وصّلي', robots: { index: false } };

/** The customer's saved places: from Wasly's own pin link (t + k), or with an SMS code. */
export default async function Page({ searchParams }: { searchParams: Promise<{ t?: string; k?: string }> }) {
  const { t, k } = await searchParams;
  const link = typeof t === 'string' && TOKEN_RE.test(t) && typeof k === 'string' && k.length <= 40 ? { token: t, k } : null;
  return <MyPlaces link={link} />;
}
