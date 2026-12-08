import { useLocalSearchParams } from 'expo-router';
import { SellerOrderScreen } from '@wasly/mobile/seller';

export default function OrderRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SellerOrderScreen key={id} id={id} />;
}
