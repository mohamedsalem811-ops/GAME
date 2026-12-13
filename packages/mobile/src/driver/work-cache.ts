import { Platform } from 'react-native';
import { File, Paths } from 'expo-file-system';

/**
 * The last work screen the server sent, kept on the phone: opened again with no signal,
 * the app still shows the order in hand (address, phone, cash) so the driver can carry on.
 */
const native = Platform.OS !== 'web';
const file = () => new File(Paths.document, 'work.json');

export interface Cached<T> {
  work: T;
  savedAt: string;
}

export async function saveWork<T extends { offer?: unknown }>(work: T) {
  if (!native) return;
  try {
    const f = file();
    if (!f.exists) f.create();
    // An offer is only good for seconds: never shown again from the phone.
    await f.write(JSON.stringify({ work: { ...work, offer: null }, savedAt: new Date().toISOString() }));
  } catch {
    // Not kept this time; the next answer tries again.
  }
}

export async function readWork<T>(): Promise<Cached<T> | null> {
  if (!native) return null;
  try {
    const f = file();
    return f.exists ? (JSON.parse(await f.text()) as Cached<T>) : null;
  } catch {
    return null;
  }
}

/** Signed out: nothing of the last driver's work stays on the phone. */
export function clearWork() {
  if (!native) return;
  try {
    const f = file();
    if (f.exists) f.delete();
  } catch {
    // Nothing to clear.
  }
}
