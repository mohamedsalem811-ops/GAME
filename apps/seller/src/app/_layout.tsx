import { RootStack } from '@wasly/mobile';

export default function RootLayout() {
  return <RootStack app="seller" screens={['home', 'orders', 'account', 'money', 'support']} />;
}
