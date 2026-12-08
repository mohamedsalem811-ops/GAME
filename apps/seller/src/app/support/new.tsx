import { useLocalSearchParams } from 'expo-router';
import { NewSupportScreen } from '@wasly/mobile/support';

/** Opened from an order with ?order=<id>&code=<code>, or from the help list. */
export default function NewSupportRoute() {
  const { order, code } = useLocalSearchParams<{ order?: string; code?: string }>();
  return <NewSupportScreen me="seller" home="/home" orderId={order} orderCode={code} />;
}
