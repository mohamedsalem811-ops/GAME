import { NextRequest, NextResponse } from 'next/server';
import { apiFetch } from '@/lib/api';

/** The price checker on the home page, through this server to the API. */
export async function GET(req: NextRequest) {
  const q = new URLSearchParams();
  for (const k of ['from', 'to', 'vehicle']) q.set(k, req.nextUrl.searchParams.get(k) ?? '');
  const res = await apiFetch(`public/site/price?${q}`).catch(() => null);
  if (!res) return NextResponse.json({ error: 'network' }, { status: 502 });
  return new NextResponse(await res.text(), { status: res.status, headers: { 'content-type': 'application/json' } });
}
