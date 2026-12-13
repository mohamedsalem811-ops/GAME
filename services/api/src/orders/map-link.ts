import { LatLng, pointFromText } from '@wasly/shared';

/** Only Google's own map hosts are ever opened: a seller's link can't make the server call anything else. */
const HOSTS = new Set(['maps.app.goo.gl', 'goo.gl', 'maps.google.com', 'google.com', 'www.google.com', 'consent.google.com', 'google.com.ly', 'www.google.com.ly']);
const HOPS = 5;
const TIMEOUT_MS = 5000;

export function allowedMapUrl(raw: string): URL | null {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.username || u.password || u.port || !HOSTS.has(u.hostname.toLowerCase())) return null;
  return u;
}

/**
 * Opens a short Google Maps link (maps.app.goo.gl/…) by following its redirects, without
 * reading any page, and returns the pin written in the address it lands on.
 */
export async function resolveMapLink(raw: string, fetchImpl: typeof fetch = fetch): Promise<LatLng | null> {
  let url = allowedMapUrl(raw);
  for (let hop = 0; url && hop < HOPS; hop++) {
    const found = pointFromText(url.toString());
    if (found) return found;
    const res = await fetchImpl(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { 'user-agent': 'Mozilla/5.0 (Linux; Android 14) WaslyLinkReader' } });
    await res.body?.cancel().catch(() => undefined);
    const next = res.headers.get('location');
    if (res.status < 300 || res.status >= 400 || !next) return null;
    url = allowedMapUrl(new URL(next, url).toString());
  }
  return url ? pointFromText(url.toString()) : null;
}
