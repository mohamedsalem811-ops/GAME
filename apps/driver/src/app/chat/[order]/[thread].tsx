import { useLocalSearchParams } from 'expo-router';
import type { ChatThread } from '@wasly/shared';
import { DriverChatScreen } from '@wasly/mobile/driver';

export default function ChatRoute() {
  const { order, thread } = useLocalSearchParams<{ order: string; thread: ChatThread }>();
  return <DriverChatScreen key={`${order}-${thread}`} orderId={order} thread={thread === 'driver_recipient' ? 'driver_recipient' : 'seller_driver'} />;
}
