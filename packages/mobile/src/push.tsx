import { useEffect } from 'react';
import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { requireOptionalNativeModule } from 'expo';
import { router } from 'expo-router';
import { OFFER_CHANNEL, OFFER_SOUND, OFFER_SOUND_CHANNEL, ORDER_CHANNEL, ORDER_QUIET_CHANNEL, PushData } from '@wasly/shared';
import { useAuth } from './auth';
import { useL } from './i18n';

import { emitPush, setPushToken } from './push-token';
export { onPush } from './push-token';

/** Seller builds from 1.5.0 draw the order's card themselves, with a line the driver moves along; older ones show plain text. */
const orderCardKind = Platform.OS === 'android' && requireOptionalNativeModule('WaslyOrderCard') ? 'live' : 'tag';

/**
 * Push needs a real app build. Expo Go on Android can't receive it, and the web has
 * no Expo push; there the apps keep checking the server every few seconds instead.
 */
export const pushSupported = () =>
  Platform.OS !== 'web' && !(Platform.OS === 'android' && Constants.executionEnvironment === ExecutionEnvironment.StoreClient);

if (Platform.OS !== 'web') {
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      // An offer already fills the screen when the app is open; no banner over it.
      const data = n.request.content.data as Partial<PushData> | undefined;
      const offer = data?.type === 'offer';
      // The order's card moving its time: into the list, without a banner or a sound.
      const quiet = data?.quiet === true;
      return { shouldPlaySound: !offer && !quiet, shouldSetBadge: false, shouldShowBanner: !offer && !quiet, shouldShowList: !offer };
    },
  });
}

/**
 * The offer chime is a file inside the app build, so only builds made after it was added
 * (driver 1.3.0 on) can ring with it. Updates over the air keep the build's version.
 */
export function buildHasOfferSound(app: 'seller' | 'driver') {
  if (app !== 'driver') return false;
  const [major = 0, minor = 0] = (Constants.expoConfig?.version ?? '0.0.0').split('.').map(Number);
  return major > 1 || (major === 1 && minor >= 3);
}

async function channels(L: (ar: string, en: string) => string, chime: boolean) {
  if (Platform.OS !== 'android') return;
  if (chime) {
    await Notifications.setNotificationChannelAsync(OFFER_SOUND_CHANNEL, {
      name: L('طلبات جديدة', 'New orders'),
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 500, 250, 500, 250, 500],
      sound: OFFER_SOUND,
      lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
    });
  }
  await Notifications.setNotificationChannelAsync(OFFER_CHANNEL, {
    name: L('طلبات جديدة', 'New orders'),
    importance: Notifications.AndroidImportance.MAX,
    vibrationPattern: [0, 500, 250, 500, 250, 500],
    sound: 'default',
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
  await Notifications.setNotificationChannelAsync(ORDER_CHANNEL, {
    name: L('أخبار الطلبات', 'Order updates'),
    importance: Notifications.AndroidImportance.HIGH,
    vibrationPattern: [0, 250, 250, 250],
    sound: 'default',
  });
  // The order card's time changes. Never sounds: Android fixes that when the channel is made.
  await Notifications.setNotificationChannelAsync(ORDER_QUIET_CHANNEL, {
    name: L('وقت وصول السائق (بلا صوت)', 'Driver’s arrival time (silent)'),
    importance: Notifications.AndroidImportance.LOW,
    sound: null,
    enableVibrate: false,
    lockscreenVisibility: Notifications.AndroidNotificationVisibility.PUBLIC,
  });
}

/**
 * Once signed in: asks to send notifications, registers this phone with the server,
 * and opens the right screen when a notification is tapped.
 */
export function PushSetup({ app }: { app: 'seller' | 'driver' }) {
  const { user, request } = useAuth();
  const { L, lang } = useL();

  useEffect(() => {
    if (!user || !pushSupported()) return;
    let cancelled = false;
    (async () => {
      const chime = buildHasOfferSound(app);
      await channels(L, chime);
      let { status } = await Notifications.getPermissionsAsync();
      if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
      if (status !== 'granted' || cancelled) return;
      const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
      const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
      await request('/push/token', { method: 'POST', body: JSON.stringify({ token, app, lang, platform: Platform.OS, offerSound: chime, ...(app === 'seller' && Platform.OS === 'android' ? { orderCard: orderCardKind } : {}) }) });
      setPushToken(token);
    })().catch(() => {
      // No notifications on this phone (no Google services, or no credentials yet): the app still checks by itself.
    });
    return () => {
      cancelled = true;
    };
  }, [user, app, lang, request, L]);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    const open = (data: Partial<PushData>) => {
      // A message opens the conversation; anything else, the order (seller) or the work screen (driver).
      if (data.type === 'support' && data.ticketId) router.push(`/support/${data.ticketId}` as never);
      else if (data.type === 'chat' && data.orderId && data.thread) {
        router.push((app === 'seller' ? `/orders/${data.orderId}/chat` : `/chat/${data.orderId}/${data.thread}`) as never);
      } else if (data.type === 'invite') router.push('/invite' as never);
      else if (data.type === 'money') router.push('/money' as never);
      else if (data.type === 'card') router.push('/cards' as never);
      else if (app === 'seller' && data.orderId) router.push(`/orders/${data.orderId}` as never);
      else if (app === 'driver') router.push('/home' as never);
    };
    const received = Notifications.addNotificationReceivedListener((n) => emitPush(n.request.content.data as Partial<PushData>));
    const tapped = Notifications.addNotificationResponseReceivedListener((r) => open(r.notification.request.content.data as Partial<PushData>));
    // Opened from a notification while the app was closed.
    const last = Notifications.getLastNotificationResponse();
    if (last) open(last.notification.request.content.data as Partial<PushData>);
    return () => {
      received.remove();
      tapped.remove();
    };
  }, [app]);

  return null;
}
