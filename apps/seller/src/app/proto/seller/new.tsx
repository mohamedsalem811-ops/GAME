import { useLocalSearchParams } from 'expo-router';
import { SellerNewOrder } from '@wasly/mobile';

export default function Page() {
  const { again } = useLocalSearchParams<{ again?: string }>();
  return <SellerNewOrder key={again ?? 'new'} againId={again} />;
}
