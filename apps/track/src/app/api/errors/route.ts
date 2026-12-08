import { NextRequest, NextResponse } from 'next/server';
import { apiFetch } from '@/lib/api';

/** The browser reports to this site; this server passes it on to the API's error log. */
export async function POST(req: NextRequest) {
  const body = await req.text();
  if (body.length > 10_000) return new NextResponse(null, { status: 413 });
  const res = await apiFetch('errors', { method: 'POST', headers: { 'content-type': 'application/json' }, body }).catch(() => null);
  return new NextResponse(null, { status: res?.status === 400 ? 400 : 204 });
}
