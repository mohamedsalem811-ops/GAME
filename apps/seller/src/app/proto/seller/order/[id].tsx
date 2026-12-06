import { useLocalSearchParams } from 'expo-router';
import { SellerOrder } from '@wasly/mobile';

export default function Page() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <SellerOrder id={id} />;
}
