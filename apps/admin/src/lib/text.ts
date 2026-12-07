import type { Language } from '@wasly/shared';

/** Dashboard wording kept next to the screens: L('عربي', 'English'). */
export const makeL = (lang: Language) => (ar: string, en: string) => (lang === 'ar' ? ar : en);
export type L = ReturnType<typeof makeL>;

export const VEHICLE_LABEL: Record<string, [string, string]> = {
  motorbike: ['دراجة نارية', 'Motorbike'],
  car: ['سيارة', 'Car'],
  van: ['فان', 'Van'],
  truck: ['شاحنة', 'Truck'],
};

export async function api<T>(path: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  // A FormData body sets its own multipart content type.
  const headers = init?.body instanceof FormData ? undefined : { 'content-type': 'application/json' };
  const res = await fetch(`/api/backend${path}`, { headers, ...init }).catch(() => null);
  if (!res) return { ok: false, error: 'network' };
  const body = res.status === 204 ? null : await res.json().catch(() => null);
  return res.ok ? { ok: true, data: body as T } : { ok: false, error: body?.error ?? 'network' };
}
