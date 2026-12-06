import { NextRequest, NextResponse } from 'next/server';
import { backendFetch } from '@/lib/session';

/** Forwards dashboard calls to the API with the staff member's token from the httpOnly cookie. */
async function forward(req: NextRequest, { params }: { params: Promise<{ path: string[] }> }) {
  const { path } = await params;
  const body = req.method === 'GET' ? undefined : await req.text();
  const res = await backendFetch(`/${path.join('/')}${req.nextUrl.search}`, { method: req.method, body }).catch(() => null);
  if (!res) return NextResponse.json({ error: 'network' }, { status: 502 });
  return new NextResponse(res.status === 204 ? null : await res.text(), {
    status: res.status,
    headers: { 'content-type': res.headers.get('content-type') ?? 'application/json' },
  });
}

export { forward as GET, forward as POST, forward as PATCH, forward as PUT, forward as DELETE };
