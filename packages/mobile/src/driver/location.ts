import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import type { DriverLocationInput } from '@wasly/shared';

/**
 * The driver's position while online. With "Allow all the time" the phone keeps
 * reporting from the background (Android shows a notification while it does);
 * otherwise only while the app is open.
 */
export const LOCATION_TASK = 'wasly-driver-location';

type Sender = (p: DriverLocationInput) => Promise<unknown>;
let send: Sender | null = null;
let watch: Location.LocationSubscription | null = null;

/** Set by the signed-in app; the background task posts through it. */
export function setLocationSender(fn: Sender | null) {
  send = fn;
}

const toInput = (l: Location.LocationObject): DriverLocationInput => ({
  lat: l.coords.latitude,
  lng: l.coords.longitude,
  accuracy: l.coords.accuracy ?? undefined,
});

// Must be defined when the JavaScript loads, outside any screen.
if (Platform.OS !== 'web') {
  try {
    TaskManager.defineTask<{ locations?: Location.LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
      const last = data?.locations?.[data.locations.length - 1];
      if (error || !last || !send) return;
      await send(toInput(last)).catch(() => undefined);
    });
  } catch {
    // Not available in this build (for example Expo Go on iPhone): the app-open watch below still works.
  }
}

export type TrackingResult = 'background' | 'foreground' | 'denied';

export async function startTracking(): Promise<TrackingResult> {
  const fg = await Location.requestForegroundPermissionsAsync().catch(() => null);
  if (!fg?.granted) return 'denied';

  const now = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced }).catch(() => null);
  if (now && send) await send(toInput(now)).catch(() => undefined);

  if (Platform.OS !== 'web') {
    try {
      const bg = await Location.requestBackgroundPermissionsAsync();
      if (bg.granted) {
        await Location.startLocationUpdatesAsync(LOCATION_TASK, {
          accuracy: Location.Accuracy.Balanced,
          timeInterval: 15_000,
          distanceInterval: 30,
          pausesUpdatesAutomatically: false,
          showsBackgroundLocationIndicator: true,
          activityType: Location.ActivityType.AutomotiveNavigation,
          foregroundService: {
            notificationTitle: 'وصّلي: أنت متصل · Wasly: you are online',
            notificationBody: 'نرسل موقعك لنصلك بأقرب الطلبات. Sharing your location to send you the nearest orders.',
            notificationColor: '#CCF23D',
          },
        });
        return 'background';
      }
    } catch {
      // Fall back to the app-open watch.
    }
  }

  watch?.remove();
  watch = await Location.watchPositionAsync(
    { accuracy: Location.Accuracy.Balanced, timeInterval: 15_000, distanceInterval: 30 },
    (l) => {
      send?.(toInput(l)).catch(() => undefined);
    },
  );
  return 'foreground';
}

export async function stopTracking() {
  watch?.remove();
  watch = null;
  if (Platform.OS === 'web') return;
  try {
    if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) await Location.stopLocationUpdatesAsync(LOCATION_TASK);
  } catch {
    // Nothing was running.
  }
}
