import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import type { ClientApp } from '@wasly/shared';
import { AuthProvider, useAuth } from '../auth';
import { I18nProvider } from '../i18n';
import { colors } from '../theme';

function Routes() {
  const { user, ready } = useAuth();
  if (!ready) return null;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
      <Stack.Protected guard={!!user}>
        <Stack.Screen name="home" />
      </Stack.Protected>
      <Stack.Protected guard={!user}>
        <Stack.Screen name="login" />
        <Stack.Screen name="verify" />
      </Stack.Protected>
    </Stack>
  );
}

/** The root layout both apps share: language, login state, and the screens each one may open. */
export function RootStack({ app }: { app: Exclude<ClientApp, 'admin'> }) {
  return (
    <I18nProvider>
      <AuthProvider app={app}>
        <StatusBar style="dark" />
        <Routes />
      </AuthProvider>
    </I18nProvider>
  );
}
