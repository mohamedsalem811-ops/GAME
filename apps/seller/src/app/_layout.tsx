import { RootStack } from '@wasly/mobile';
// A screen that crashes shows a "Try again" screen and is reported to the error log.
export { ErrorBoundary } from '@wasly/mobile';

export default function RootLayout() {
  return <RootStack app="seller" screens={['home', 'orders', 'account', 'money', 'bank', 'support', 'addresses', 'cards', 'practice', 'invite']} />;
}
