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

/** "ends in 5 days", "ended 3 days ago": a driver document's end date. */
export function expiryText(L: (ar: string, en: string) => string, daysLeft: number) {
  if (daysLeft > 1) return L(`تنتهي بعد ${daysLeft} يومًا`, `ends in ${daysLeft} days`);
  if (daysLeft === 1) return L('تنتهي غدًا', 'ends tomorrow');
  if (daysLeft === 0) return L('تنتهي اليوم', 'ends today');
  return L(`انتهت منذ ${-daysLeft} يومًا`, `ended ${-daysLeft} days ago`);
}

/** Driver documents with an end date. */
export const EXPIRING_DOC_LABEL: Record<string, [string, string]> = {
  id_card: ['البطاقة الشخصية', 'ID card'],
  licence: ['رخصة القيادة', 'Driving licence'],
  vehicle_papers: ['أوراق المركبة', 'Vehicle papers'],
};
