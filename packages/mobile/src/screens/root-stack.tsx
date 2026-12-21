import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import type { ClientApp } from '@wasly/shared';
import { AuthProvider, useAuth } from '../auth';
import { I18nProvider } from '../i18n';
import { ThemeProvider, useTheme, useWaslyFonts } from '../ds/theme';
import { PushSetup } from '../push';
import { ConnectionBar } from '../connection-bar';
import { installErrorReporting } from '../error-report';
import { IncomingShare } from '../seller/share-in';

function Routes({ app, screens }: { app: Exclude<ClientApp, 'admin'>; screens: string[] }) {
  const { user, ready, needsPassword } = useAuth();
  const { colors, dark } = useTheme();
  if (!ready) return null;
  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      {user ? <PushSetup app={app} /> : null}
      {/* A customer's message shared into the seller app opens a filled-in order. */}
      {app === 'seller' && user && !needsPassword ? <IncomingShare /> : null}
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
        {/* Signed in without a password of their own: choose one before anything else. */}
        <Stack.Protected guard={!!user && needsPassword}>
          <Stack.Screen name="password" />
        </Stack.Protected>
        <Stack.Protected guard={!!user && !needsPassword}>
          {screens.map((name) => (
            <Stack.Screen key={name} name={name} />
          ))}
        </Stack.Protected>
        <Stack.Protected guard={!user}>
          <Stack.Screen name="login" />
          <Stack.Screen name="verify" />
        </Stack.Protected>
        {/* Step 2 prototypes with sample data: open to everyone, no login. */}
        <Stack.Screen name="proto" />
      </Stack>
      <ConnectionBar />
    </>
  );
}

/** The root layout both apps share: fonts, theme, language, login state, and the screens each one may open. */
export function RootStack({ app, screens = ['home'] }: { app: Exclude<ClientApp, 'admin'>; /** Routes that need a login. */ screens?: string[] }) {
  installErrorReporting(app);
  const fontsReady = useWaslyFonts();
  if (!fontsReady) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <I18nProvider>
          <AuthProvider app={app}>
            <Routes app={app} screens={screens} />
          </AuthProvider>
        </I18nProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
