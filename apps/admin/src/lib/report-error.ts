import type { ErrorReport } from '@wasly/shared';

/** Sends what broke in the browser to our own error log. Never throws, never sends personal data. */
export function reportError(error: unknown, fatal = false) {
  if (process.env.NODE_ENV !== 'production') return;
  const e = error instanceof Error ? error : new Error(String(error));
  const body: ErrorReport = {
    source: 'admin',
    message: (e.message || e.name || 'Error').slice(0, 500),
    stack: e.stack?.slice(0, 4000),
    // The page without its query string; tokens in the path are removed on the server.
    route: location.pathname.slice(0, 200),
    platform: navigator.userAgent.match(/(Android|iPhone|iPad|Windows|Mac OS X|Linux)/)?.[1] ?? 'web',
    fatal,
  };
  fetch('/api/backend/errors', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => undefined);
}
