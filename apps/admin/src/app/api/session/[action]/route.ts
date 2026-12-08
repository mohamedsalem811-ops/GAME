import { NextRequest, NextResponse } from 'next/server';
import type { AuthTokens } from '@wasly/shared';
import { apiUrl, clearSession, REFRESH_COOKIE, saveSession, visitorHeaders } from '@/lib/session';
import { LANG_COOKIE } from '@/lib/i18n';

/** Login, logout and language switching for the dashboard. Tokens live in httpOnly cookies only. */
export async function POST(req: NextRequest, { params }: { params: Promise<{ action: string }> }) {
  const { action } = await params;
  const body = await req.json().catch(() => ({}));

  if (action === 'request' || action === 'verify') {
    const res = await fetch(apiUrl(`/auth/otp/${action}`), {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...(await visitorHeaders()) },
      body: JSON.stringify({ ...body, app: 'admin' }),
      cache: 'no-store',
    }).catch(() => null);
    if (!res) return NextResponse.json({ error: 'network' }, { status: 502 });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return NextResponse.json(data, { status: res.status });
    if (action === 'verify') {
      await saveSession(data as AuthTokens);
      return NextResponse.json({ user: (data as AuthTokens).user });
    }
    return NextResponse.json(data);
  }

  if (action === 'logout') {
    const refreshToken = req.cookies.get(REFRESH_COOKIE)?.value;
    if (refreshToken) {
      await fetch(apiUrl('/auth/logout'), {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ refreshToken }),
      }).catch(() => undefined);
    }
    await clearSession();
    return new NextResponse(null, { status: 204 });
  }

  if (action === 'language') {
    const res = new NextResponse(null, { status: 204 });
    res.cookies.set(LANG_COOKIE, body.lang === 'en' ? 'en' : 'ar', { path: '/', maxAge: 365 * 24 * 60 * 60 });
    return res;
  }

  return NextResponse.json({ error: 'not_found' }, { status: 404 });
}
