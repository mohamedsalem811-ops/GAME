import { Redirect } from 'expo-router';
import { useAuth } from '@wasly/mobile';

export default function Index() {
  const { user, needsPassword } = useAuth();
  return <Redirect href={(user ? (needsPassword ? '/password' : '/home') : '/login') as never} />;
}
