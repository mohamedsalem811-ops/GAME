import { NextRequest, NextResponse } from 'next/server';
import { API_URL, TOKEN_RE } from '@/lib/api';

/** A problem the recipient reports goes through this server to the support desk. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const res = await fetch(`${API_URL}/api/public/track/${token}/support`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: await req.text(),
  }).catch(() => null);
  if (!res) return NextResponse.json({ error: 'network' }, { status: 502 });
  return new NextResponse(await res.text(), { status: res.status, headers: { 'content-type': 'application/json' } });
}
