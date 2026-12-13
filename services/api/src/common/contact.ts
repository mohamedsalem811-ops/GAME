import type { KvStore } from './kv-store';

/** Silence longer than this between two requests from a driver's phone counts as a gap in contact. */
export const CONTACT_GAP_MS = 2 * 60_000;
/** How long the last contact is remembered: past the longest a step can wait on the phone. */
const SEEN_TTL_SECONDS = 13 * 3600;
const GAPS_KEPT = 20;

const seenKey = (driverId: string) => `driver:seen:${driverId}`;
const gapsKey = (driverId: string) => `driver:gaps:${driverId}`;

/**
 * Called on every request from a driver's phone. When the phone was silent for a while,
 * the silence is kept: a step saved on the phone may only carry a time from inside one.
 */
export async function heardFrom(kv: KvStore, driverId: string, now = Date.now()) {
  const prev = await kv.get(seenKey(driverId));
  const from = prev ? Number(prev) : now - SEEN_TTL_SECONDS * 1000;
  if (now - from > CONTACT_GAP_MS) await kv.pushCapped(gapsKey(driverId), `${from}-${now}`, GAPS_KEPT);
  await kv.set(seenKey(driverId), String(now), SEEN_TTL_SECONDS);
}

/** Whether the server heard nothing from the driver's phone at this moment. */
export async function wasSilentAt(kv: KvStore, driverId: string, at: Date): Promise<boolean> {
  const t = at.getTime();
  return (await kv.list(gapsKey(driverId))).some((g) => {
    const [from, to] = g.split('-').map(Number);
    return t >= from && t <= to;
  });
}
