/** The API, reached from this server (never from the browser, so no CORS and no public API address). */
export const API_URL = (process.env.API_URL ?? 'http://localhost:4000').replace(/\/$/, '');

/** Calls the API, passing on the visitor's address so the API can apply its per-visitor limits. */
export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const { headers } = await import('next/headers');
  const sent = new Headers(init.headers);
  const from = (await headers()).get('x-forwarded-for');
  if (from) sent.set('x-forwarded-for', from);
  return fetch(`${API_URL}/api/${path.replace(/^\//, '')}`, { cache: 'no-store', ...init, headers: sent });
}

export const TOKEN_RE = /^[A-Za-z0-9_-]{10,40}$/;

export interface LocateInfo {
  code: string;
  shopName: string | null;
  recipientName: string;
  landmark: string | null;
  area: string | null;
  shared: boolean;
  /** No pin needed: the area is known, and the customer can just confirm they are ready. */
  canConfirm?: boolean;
  /** Dirhams, once the price is known. */
  toPay: number | null;
  paymentMethod: 'cash' | 'transfer' | 'prepaid';
  status: string;
  /** For valuable orders, while the driver is on the way: read it to the driver at the door. */
  deliveryCode: string | null;
  /** Where the recipient follows the order once the pin is in. */
  trackToken: string | null;
  /** For bank-transfer orders: where to send the money, and whether it arrived. */
  transfer: import('@wasly/shared').TransferInfo | null;
  /** The customer's saved places as one-tap buttons (Wasly's own link only). */
  places?: import('@wasly/shared').PlaceChoice[];
  /** The "save my place" tick is offered. */
  canSave?: boolean;
  /** Sent to a saved place: its name. */
  placeName?: string | null;
  /** When the customer will be home: the choices while it can change, and the one chosen. */
  windows?: import('@wasly/shared').WindowChoices | null;
  window?: import('@wasly/shared').OrderWindow | null;
}

export async function getLocate(token: string, k?: string): Promise<LocateInfo | null> {
  const key = k && /^[A-Za-z0-9_-]{8,40}$/.test(k) ? `?k=${k}` : '';
  const res = await apiFetch(`public/locate/${token}${key}`, { cache: 'no-store' }).catch(() => null);
  if (!res?.ok) return null;
  return res.json();
}

export async function getTrack(token: string): Promise<import('@wasly/shared').TrackView | null> {
  const res = await apiFetch(`public/track/${token}`, { cache: 'no-store' }).catch(() => null);
  if (!res?.ok) return null;
  return res.json();
}

export async function getCard(token: string): Promise<import('@wasly/shared').CardView | null> {
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token)) return null;
  const res = await apiFetch(`public/cards/${token}`).catch(() => null);
  if (!res?.ok) return null;
  return res.json();
}
