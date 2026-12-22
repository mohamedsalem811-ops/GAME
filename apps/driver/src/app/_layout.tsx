import { RootStack } from '@wasly/mobile';
// The background location task must be registered as the app starts.
import '@wasly/mobile/driver';

// A screen that crashes shows a "Try again" screen and is reported to the error log.
export { ErrorBoundary } from '@wasly/mobile';

export default function RootLayout() {
  return <RootStack app="driver" screens={['home', 'money', 'chat/[order]/[thread]', 'support', 'cards', 'practice', 'invite']} />;
}
