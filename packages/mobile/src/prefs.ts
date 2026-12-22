import { useEffect, useState } from 'react';
import { storage } from './storage';

/** Small choices kept on this phone. Read once, then shared by every open screen. */
const cache = new Map<string, string | null>();
const listeners = new Map<string, Set<(v: string | null) => void>>();

export async function readPref(key: string): Promise<string | null> {
  if (!cache.has(key)) cache.set(key, await storage.get(key).catch(() => null));
  return cache.get(key) ?? null;
}

export function writePref(key: string, value: string | null) {
  cache.set(key, value);
  listeners.get(key)?.forEach((fn) => fn(value));
  // The choice still holds until the app closes if the phone can't save it.
  void (value === null ? storage.remove(key) : storage.set(key, value)).catch(() => undefined);
}

/** undefined while it is being read for the first time; null when nothing was chosen. */
export function usePref(key: string): [string | null | undefined, (v: string | null) => void] {
  const [value, setValue] = useState<string | null | undefined>(() => (cache.has(key) ? cache.get(key) : undefined));
  useEffect(() => {
    let live = true;
    const set = listeners.get(key) ?? new Set();
    listeners.set(key, set);
    set.add(setValue);
    void readPref(key).then((v) => live && setValue(v));
    return () => {
      live = false;
      set.delete(setValue);
    };
  }, [key]);
  return [value, (v) => writePref(key, v)];
}

/** One per person: two people can share a phone. SecureStore allows letters, digits, dots, dashes and underscores. */
export const prefKey = (name: string, userId: string | null | undefined) => `wasly_${name}_${userId ?? 'none'}`;
