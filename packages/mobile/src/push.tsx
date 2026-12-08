import { useEffect } from 'react';
import { Platform } from 'react-native';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { OFFER_CHANNEL, ORDER_CHANNEL, PushData } from '@wasly/shared';
import { useAuth } from './auth';
import { useL } from './i18n';

import { emitPush, setPushToken } from './push-token';
export { onPush } from './push-token';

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
      const offer = (n.request.content.data as Partial<PushData> | undefined)?.type === 'offer';
      return { shouldPlaySound: !offer, shouldSetBadge: false, shouldShowBanner: !offer, shouldShowList: !offer };
    },
  });
}

async function channels(L: (ar: string, en: string) => string) {
  if (Platform.OS !== 'android') return;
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
      await channels(L);
      let { status } = await Notifications.getPermissionsAsync();
      if (status !== 'granted') status = (await Notifications.requestPermissionsAsync()).status;
      if (status !== 'granted' || cancelled) return;
      const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
      const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
      await request('/push/token', { method: 'POST', body: JSON.stringify({ token, app, lang, platform: Platform.OS }) });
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
      } else if (data.type === 'money') router.push('/money' as never);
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
