import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import * as Location from 'expo-location';
import { Directory, File, Paths } from 'expo-file-system';
import type { PhotoKind, PhotoView, StepMeta } from '@wasly/shared';
import { newRequestKey, type CallInit } from '../api';

/**
 * Steps a driver takes with no signal: kept on the phone, with their photos, and sent in
 * order once the server can be reached. Each keeps its own request key, so a step that
 * reached the server before its answer was lost is never counted twice.
 */
export type QueuedPath = 'arrived' | 'picked-up' | 'delivered' | 'failed' | 'returned';

export interface QueuedStep {
  key: string;
  orderId: string;
  path: QueuedPath;
  body: Record<string, unknown>;
  photoKind?: PhotoKind;
  /** Photos still on the phone; each moves to photoIds once uploaded. */
  uris: string[];
  photoIds: string[];
  meta: StepMeta;
}

type Request = <T>(path: string, init?: CallInit) => Promise<T>;

let steps: QueuedStep[] = [];
let loaded = false;
let flushing: Promise<void> | null = null;
/** The last step the server refused when it finally arrived, for the driver to see. */
let refused: { orderId: string; path: QueuedPath; code: string } | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((fn) => fn());

const native = Platform.OS !== 'web';
const dir = () => new Directory(Paths.document, 'outbox');
const store = () => new File(Paths.document, 'outbox.json');

async function load() {
  if (loaded) return;
  loaded = true;
  if (!native) return;
  try {
    const f = store();
    if (f.exists) steps = JSON.parse(await f.text()) as QueuedStep[];
  } catch {
    steps = [];
  }
}

async function save() {
  changed();
  if (!native) return;
  try {
    const f = store();
    if (!f.exists) f.create();
    await f.write(JSON.stringify(steps));
  } catch {
    // Kept in memory until the app closes.
  }
}

/** Copies a photo out of the cache, which the phone may empty, into the app's own files. */
async function keep(uri: string): Promise<string> {
  if (!native) return uri;
  try {
    const d = dir();
    if (!d.exists) d.create();
    const to = new File(d, `${newRequestKey()}.jpg`);
    await new File(uri).copy(to);
    return to.uri;
  } catch {
    return uri;
  }
}

function forget(uris: string[]) {
  if (!native) return;
  for (const u of uris) {
    try {
      const f = new File(u);
      if (f.exists && u.includes('/outbox/')) f.delete();
    } catch {
      // Left for the phone to clear.
    }
  }
}

/** Where the phone is now, if it knows quickly; the server checks the distance to the stop with it. */
async function here(): Promise<StepMeta['where']> {
  if (!native) return undefined;
  try {
    const l = (await Location.getLastKnownPositionAsync({ maxAge: 2 * 60_000 })) ?? (await Promise.race([Location.getCurrentPositionAsync({}), new Promise<null>((r) => setTimeout(() => r(null), 3000))]));
    return l ? { lat: l.coords.latitude, lng: l.coords.longitude, accuracy: l.coords.accuracy ?? undefined } : undefined;
  } catch {
    return undefined;
  }
}

export const outbox = {
  /** Steps still waiting for this order (all orders when none is given). */
  pending(orderId?: string) {
    return steps.filter((s) => !orderId || s.orderId === orderId).length;
  },

  async add(step: { orderId: string; path: QueuedPath; body: Record<string, unknown>; photoKind?: PhotoKind; uris?: string[]; photoIds?: string[] }) {
    await load();
    const uris = await Promise.all((step.uris ?? []).map(keep));
    steps.push({ key: newRequestKey(), orderId: step.orderId, path: step.path, body: step.body, photoKind: step.photoKind, uris, photoIds: step.photoIds ?? [], meta: { doneAt: new Date().toISOString(), where: await here() } });
    await save();
  },

  /** Sends what is waiting, oldest first; stops at the first step that still can't get through. */
  flush(request: Request): Promise<void> {
    flushing ??= (async () => {
      await load();
      while (steps.length) {
        const s = steps[0];
        try {
          while (s.uris.length) {
            const form = new FormData();
            form.append('kind', s.photoKind ?? 'pickup');
            if (native) form.append('photo', { uri: s.uris[0], name: 'photo.jpg', type: 'image/jpeg' } as unknown as Blob);
            else form.append('photo', await (await fetch(s.uris[0])).blob(), 'photo.jpg');
            const photo = await request<PhotoView>('/photos', { method: 'POST', body: form });
            s.photoIds.push(photo.id);
            forget([s.uris.shift()!]);
            await save();
          }
          const photoIds = [...((s.body.photoIds as string[] | undefined) ?? []), ...s.photoIds];
          await request(`/driver/job/${s.path}`, {
            method: 'POST',
            body: JSON.stringify({ ...s.body, ...(s.photoKind ? { photoIds } : {}), ...s.meta }),
            idempotencyKey: s.key,
          });
        } catch (e) {
          const code = (e as { code?: string }).code ?? 'network';
          if (code === 'network') break;
          // The server said no (the order moved on, or a rule): drop it and tell the driver.
          refused = { orderId: s.orderId, path: s.path, code };
        }
        steps.shift();
        forget(s.uris);
        await save();
      }
    })().finally(() => {
      flushing = null;
    });
    return flushing;
  },

  /** Takes the last refusal, once. */
  takeRefused() {
    const r = refused;
    refused = null;
    return r;
  },

  subscribe(fn: () => void) {
    listeners.add(fn);
    void load().then(fn);
    return () => void listeners.delete(fn);
  },
};

/** How many steps wait on the phone, kept up to date. */
export function useOutboxCount() {
  const [n, setN] = useState(outbox.pending());
  useEffect(() => outbox.subscribe(() => setN(outbox.pending())), []);
  return n;
}
