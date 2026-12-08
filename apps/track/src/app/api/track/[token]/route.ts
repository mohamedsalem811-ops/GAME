import { NextRequest, NextResponse } from 'next/server';
import { API_URL, TOKEN_RE } from '@/lib/api';

/** The tracking page asks here every few seconds; this server asks the API. */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const res = await fetch(`${API_URL}/api/public/track/${token}`, { cache: 'no-store' }).catch(() => null);
  if (!res) return NextResponse.json({ error: 'network' }, { status: 502 });
  return new NextResponse(await res.text(), { status: res.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}
