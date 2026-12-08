import { useLocalSearchParams } from 'expo-router';
import { SupportChatScreen } from '@wasly/mobile/support';

export default function SupportChatRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SupportChatScreen key={id} id={id} me="seller" home="/home" />;
}
