import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import type { ClientApp } from '@wasly/shared';
import { AuthProvider, useAuth } from '../auth';
import { I18nProvider } from '../i18n';
import { ThemeProvider, useTheme, useWaslyFonts } from '../ds/theme';

function Routes() {
  const { user, ready } = useAuth();
  const { colors, dark } = useTheme();
  if (!ready) return null;
  return (
    <>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }}>
        <Stack.Protected guard={!!user}>
          <Stack.Screen name="home" />
        </Stack.Protected>
        <Stack.Protected guard={!user}>
          <Stack.Screen name="login" />
          <Stack.Screen name="verify" />
        </Stack.Protected>
        {/* Step 2 prototypes with sample data: open to everyone, no login. */}
        <Stack.Screen name="proto" />
      </Stack>
    </>
  );
}

/** The root layout both apps share: fonts, theme, language, login state, and the screens each one may open. */
export function RootStack({ app }: { app: Exclude<ClientApp, 'admin'> }) {
  const fontsReady = useWaslyFonts();
  if (!fontsReady) return null;
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <I18nProvider>
          <AuthProvider app={app}>
            <Routes />
          </AuthProvider>
        </I18nProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
