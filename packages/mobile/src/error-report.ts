import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Updates from 'expo-updates';
import type { ErrorReport } from '@wasly/shared';
import { API_URL } from './api';

let source: 'seller' | 'driver' = 'seller';
let installed = false;

function version(): string {
  const app = Constants.expoConfig?.version ?? '?';
  // Which over-the-air update is running tells us whether a fix has reached the phone.
  const update = Updates.updateId ? Updates.updateId.slice(0, 8) : 'built-in';
  return `${app} ${update}`.slice(0, 40);
}

/** Sends what broke to our own server (the error log in the dashboard). Never throws. */
export function reportError(error: unknown, extra: { route?: string; fatal?: boolean } = {}) {
  if (__DEV__) return;
  const e = error instanceof Error ? error : new Error(String(error));
  const body: ErrorReport = {
    source,
    message: (e.message || e.name || 'Error').slice(0, 500),
    stack: e.stack?.slice(0, 4000),
    route: extra.route?.slice(0, 200),
    version: version(),
    platform: `${Platform.OS} ${Platform.Version}`.slice(0, 40),
    fatal: extra.fatal,
  };
  fetch(`${API_URL}/api/errors`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => undefined);
}

/** Once, as the app starts: catch errors no screen caught. */
export function installErrorReporting(app: 'seller' | 'driver') {
  source = app;
  if (installed) return;
  installed = true;
  const g = globalThis as unknown as { ErrorUtils?: { getGlobalHandler(): (e: unknown, fatal?: boolean) => void; setGlobalHandler(fn: (e: unknown, fatal?: boolean) => void): void } };
  const previous = g.ErrorUtils?.getGlobalHandler();
  g.ErrorUtils?.setGlobalHandler((e, fatal) => {
    reportError(e, { fatal });
    previous?.(e, fatal);
  });
}
