import type { AuthTokens, ClientApp, PublicUser } from '@wasly/shared';

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');

export class ApiRequestError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    /** Anything else the server sent with the error, such as when a closed shop opens. */
    public readonly details: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

export type CallInit = RequestInit & {
  token?: string;
  /** The same key on a repeat means "the same request": the server answers it once. */
  idempotencyKey?: string;
};

/** A request that hangs is worse than one that fails: the user can try again. Photos get longer. */
const TIMEOUT_MS = 20_000;
const UPLOAD_TIMEOUT_MS = 120_000;

/* ---- Whether the server can be reached, for the "no connection" bar ---- */
let offline = false;
const listeners = new Set<(offline: boolean) => void>();
function setOffline(next: boolean) {
  if (next === offline) return;
  offline = next;
  listeners.forEach((fn) => fn(next));
}
export const connection = {
  get offline() {
    return offline;
  },
  subscribe(fn: (offline: boolean) => void) {
    listeners.add(fn);
    return () => void listeners.delete(fn);
  },
};

/** A fresh key for one user action, such as placing one order. */
export function newRequestKey(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

async function send(path: string, init: CallInit): Promise<Response> {
  const upload = init.body instanceof FormData;
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), upload ? UPLOAD_TIMEOUT_MS : TIMEOUT_MS);
  try {
    const res = await fetch(`${API_URL}/api${path}`, {
      ...init,
      signal: abort.signal,
      headers: {
        // Uploads set their own multipart type.
        ...(upload ? {} : { 'content-type': 'application/json' }),
        ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
        ...(init.idempotencyKey ? { 'idempotency-key': init.idempotencyKey } : {}),
      },
    });
    setOffline(false);
    return res;
  } finally {
    clearTimeout(timer);
  }
}

export async function call<T>(path: string, init: CallInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await send(path, init);
  } catch {
    // Reading is safe to repeat: one more try after a short wait, since mobile networks drop for a moment.
    const safe = !init.method || init.method === 'GET' || !!init.idempotencyKey;
    if (!safe) {
      setOffline(true);
      throw new ApiRequestError('network', 0);
    }
    await new Promise((r) => setTimeout(r, 1500));
    try {
      res = await send(path, init);
    } catch {
      setOffline(true);
      throw new ApiRequestError('network', 0);
    }
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiRequestError(data.error ?? 'unknown', res.status, data);
  return data as T;
}

export const api = {
  requestCode: (phone: string, app: ClientApp) =>
    call<{ resendAfterSeconds: number }>('/auth/otp/request', { method: 'POST', body: JSON.stringify({ phone, app }) }),
  verifyCode: (phone: string, code: string, app: ClientApp) =>
    call<AuthTokens>('/auth/otp/verify', { method: 'POST', body: JSON.stringify({ phone, code, app }) }),
  refresh: (refreshToken: string) =>
    call<AuthTokens>('/auth/refresh', { method: 'POST', body: JSON.stringify({ refreshToken }) }),
  logout: (refreshToken: string) =>
    call<void>('/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken }) }),
  login: (phone: string, password: string, app: ClientApp) =>
    call<AuthTokens>('/auth/login', { method: 'POST', body: JSON.stringify({ phone, password, app }) }),
  deviceLogin: (deviceId: string, secret: string, app: ClientApp) =>
    call<AuthTokens>('/auth/device/login', { method: 'POST', body: JSON.stringify({ deviceId, secret, app }) }),
  me: (token: string) => call<PublicUser>('/me', { token }),
};
