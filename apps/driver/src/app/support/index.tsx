import { featuresOf } from '@wasly/mobile';
import { SupportListScreen } from '@wasly/mobile/support';

export default function SupportRoute() {
  return <SupportListScreen home="/home" practice={featuresOf(null).practiceDelivery} />;
}
