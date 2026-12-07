import { NextRequest, NextResponse } from 'next/server';
import type { AuthTokens } from '@wasly/shared';

const ACCESS_COOKIE = 'wasly_access';
const REFRESH_COOKIE = 'wasly_refresh';
const secure = process.env.NODE_ENV === 'production';

/** Seconds until the access token expires, or 0 if it is missing or unreadable. */
function secondsLeft(token: string | undefined): number {
  if (!token) return 0;
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()) as { exp?: number };
    return (payload.exp ?? 0) - Date.now() / 1000;
  } catch {
    return 0;
  }
}

/**
 * Renews the session before a page renders. Pages cannot save cookies, so
 * without this a renewed session was lost and staff were logged out every
 * 15 minutes.
 */
export async function proxy(req: NextRequest) {
  const refreshToken = req.cookies.get(REFRESH_COOKIE)?.value;
  if (!refreshToken || secondsLeft(req.cookies.get(ACCESS_COOKIE)?.value) > 60) return NextResponse.next();

  let tokens: AuthTokens;
  try {
    const res = await fetch(`${process.env.API_URL ?? 'http://localhost:4000'}/api/auth/refresh`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ refreshToken }),
      cache: 'no-store',
    });
    if (!res.ok) return NextResponse.next();
    tokens = (await res.json()) as AuthTokens;
  } catch {
    return NextResponse.next();
  }

  // The page rendering this request sees the new tokens; the browser keeps them.
  req.cookies.set(ACCESS_COOKIE, tokens.accessToken);
  req.cookies.set(REFRESH_COOKIE, tokens.refreshToken);
  const res = NextResponse.next({ request: { headers: req.headers } });
  res.cookies.set(ACCESS_COOKIE, tokens.accessToken, { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: 15 * 60 });
  res.cookies.set(REFRESH_COOKIE, tokens.refreshToken, { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: 30 * 24 * 60 * 60 });
  return res;
}

export const config = {
  matcher: ['/((?!_next/|icon.svg|favicon.ico|login|api/session).*)'],
};
