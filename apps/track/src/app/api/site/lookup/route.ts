import { NextRequest, NextResponse } from 'next/server';
import { apiFetch } from '@/lib/api';

/** From the home page, through this server to the API, which applies its per-visitor limits. */
export async function POST(req: NextRequest) {
  const res = await apiFetch('public/site/lookup', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: (await req.text()).slice(0, 4000),
  }).catch(() => null);
  if (!res) return NextResponse.json({ error: 'network' }, { status: 502 });
  return new NextResponse(await res.text(), { status: res.status, headers: { 'content-type': 'application/json' } });
}
