import { Redirect } from 'expo-router';
import { useAuth } from '@wasly/mobile';

export default function Index() {
  const { user } = useAuth();
  return <Redirect href={user ? '/home' : '/login'} />;
}
