import { RootStack } from '@wasly/mobile';
// The background location task must be registered as the app starts.
import '@wasly/mobile/driver';

export default function RootLayout() {
  return <RootStack app="driver" screens={['home', 'money', 'chat/[order]/[thread]', 'support']} />;
}
