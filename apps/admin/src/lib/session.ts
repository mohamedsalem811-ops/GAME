import { cookies, headers } from 'next/headers';
import type { AuthTokens, PublicUser } from '@wasly/shared';

export const ACCESS_COOKIE = 'wasly_access';
export const REFRESH_COOKIE = 'wasly_refresh';

export function apiUrl(path: string): string {
  return `${process.env.API_URL ?? 'http://localhost:4000'}/api${path}`;
}

/** The visitor's address, passed on so the API can apply its per-visitor limits. */
export async function visitorHeaders(): Promise<Record<string, string>> {
  const from = (await headers()).get('x-forwarded-for');
  return from ? { 'x-forwarded-for': from } : {};
}

const secure = process.env.NODE_ENV === 'production';

export async function saveSession(tokens: AuthTokens) {
  const jar = await cookies();
  jar.set(ACCESS_COOKIE, tokens.accessToken, { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: 15 * 60 });
  jar.set(REFRESH_COOKIE, tokens.refreshToken, { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: 30 * 24 * 60 * 60 });
}

export async function clearSession() {
  const jar = await cookies();
  jar.delete(ACCESS_COOKIE);
  jar.delete(REFRESH_COOKIE);
}

/** Calls the API as the logged-in staff member, refreshing the access token once if it expired. */
export async function backendFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const jar = await cookies();
  const visitor = await visitorHeaders();
  const call = (token?: string) =>
    fetch(apiUrl(path), {
      ...init,
      headers: { 'content-type': 'application/json', ...visitor, ...(token ? { authorization: `Bearer ${token}` } : {}), ...init.headers },
      cache: 'no-store',
    });

  let res = await call(jar.get(ACCESS_COOKIE)?.value);
  const refreshToken = jar.get(REFRESH_COOKIE)?.value;
  if (res.status === 401 && refreshToken) {
    const refreshed = await fetch(apiUrl('/auth/refresh'), {
      method: 'POST',
      headers: { 'content-type': 'application/json', ...visitor },
      body: JSON.stringify({ refreshToken }),
      cache: 'no-store',
    });
    if (refreshed.ok) {
      const tokens = (await refreshed.json()) as AuthTokens;
      try {
        await saveSession(tokens);
      } catch {
        // Server components cannot set cookies; the next route handler call will.
      }
      res = await call(tokens.accessToken);
    }
  }
  return res;
}

export async function currentUser(): Promise<PublicUser | null> {
  const jar = await cookies();
  if (!jar.get(ACCESS_COOKIE) && !jar.get(REFRESH_COOKIE)) return null;
  try {
    const res = await backendFetch('/me');
    return res.ok ? ((await res.json()) as PublicUser) : null;
  } catch {
    // API unreachable: treat as logged out so the login page still renders.
    return null;
  }
}
