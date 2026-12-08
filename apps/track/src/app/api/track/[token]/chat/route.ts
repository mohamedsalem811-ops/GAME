import { NextRequest, NextResponse } from 'next/server';
import { API_URL, TOKEN_RE } from '@/lib/api';

const AFTER_RE = /^[0-9TZ:.+-]{10,40}$/;

/** The recipient's conversation with the driver goes through this server to the API. */
export async function GET(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const after = req.nextUrl.searchParams.get('after');
  const q = after && AFTER_RE.test(after) ? `?after=${encodeURIComponent(after)}` : '';
  const res = await fetch(`${API_URL}/api/public/track/${token}/chat${q}`, { cache: 'no-store' }).catch(() => null);
  if (!res) return NextResponse.json({ error: 'network' }, { status: 502 });
  return new NextResponse(await res.text(), { status: res.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!TOKEN_RE.test(token)) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const res = await fetch(`${API_URL}/api/public/track/${token}/chat`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: await req.text(),
  }).catch(() => null);
  if (!res) return NextResponse.json({ error: 'network' }, { status: 502 });
  return new NextResponse(await res.text(), { status: res.status, headers: { 'content-type': 'application/json' } });
}
