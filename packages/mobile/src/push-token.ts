import type { PushData } from '@wasly/shared';

/** The push token this phone registered, so sign-out can remove it. */
let registered: string | null = null;
export const currentPushToken = () => registered;
export const setPushToken = (t: string | null) => {
  registered = t;
};

/** Screens that want to react the moment a notification arrives (the driver's offers). */
const listeners = new Set<(data: Partial<PushData>) => void>();
export function onPush(cb: (data: Partial<PushData>) => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
export const emitPush = (data: Partial<PushData>) => listeners.forEach((cb) => cb(data));
