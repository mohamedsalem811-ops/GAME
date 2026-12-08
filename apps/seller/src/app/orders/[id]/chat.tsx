import { useLocalSearchParams } from 'expo-router';
import { SellerChatScreen } from '@wasly/mobile/seller';

export default function OrderChatRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SellerChatScreen key={id} id={id} />;
}
