import { NextRequest, NextResponse } from 'next/server';
import { MY_PLACES_SESSION_HEADER } from '@wasly/shared';
import { apiFetch } from '@/lib/api';

const SEGMENT = /^([0-9a-f-]{36}|code|session|tips)$/;

/** "مواقعي" goes through this server to the API, with the page's session header. */
async function pass(req: NextRequest, { params }: { params: Promise<{ path?: string[] }> }) {
  const path = (await params).path ?? [];
  if (path.length > 3 || !path.every((p) => SEGMENT.test(p))) return NextResponse.json({ error: 'not_found' }, { status: 404 });
  const headers = new Headers({ 'content-type': 'application/json' });
  const session = req.headers.get(MY_PLACES_SESSION_HEADER);
  if (session) headers.set(MY_PLACES_SESSION_HEADER, session);
  const body = ['POST', 'PATCH'].includes(req.method) ? await req.text() : undefined;
  const res = await apiFetch(['public/places', ...path].join('/'), { method: req.method, headers, body }).catch(() => null);
  if (!res) return NextResponse.json({ error: 'network' }, { status: 502 });
  return new NextResponse(await res.text(), { status: res.status, headers: { 'content-type': 'application/json' } });
}

export const GET = pass;
export const POST = pass;
export const PATCH = pass;
export const DELETE = pass;
