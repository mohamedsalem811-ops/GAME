import type { AuthTokens, ClientApp, PublicUser } from '@wasly/shared';

export const API_URL = (process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');

export class ApiRequestError extends Error {
  constructor(public readonly code: string, public readonly status: number) {
    super(code);
  }
}

export async function call<T>(path: string, init: RequestInit & { token?: string } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}/api${path}`, {
      ...init,
      headers: {
        // Uploads set their own multipart type.
        ...(init.body instanceof FormData ? {} : { 'content-type': 'application/json' }),
        ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
      },
    });
  } catch {
    throw new ApiRequestError('network', 0);
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiRequestError(data.error ?? 'unknown', res.status);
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
  me: (token: string) => call<PublicUser>('/me', { token }),
};
