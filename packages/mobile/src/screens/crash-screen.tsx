import { useEffect } from 'react';
import { I18nManager, Pressable, Text, View } from 'react-native';
import { usePathname } from 'expo-router';
import { reportError } from '../error-report';

/**
 * Shown instead of a screen that crashed. It sits outside the app's theme and language
 * (they may be what broke), so it is plain and in both languages.
 */
export function CrashScreen({ error, retry }: { error: Error; retry: () => Promise<void> }) {
  const route = usePathname();
  useEffect(() => {
    reportError(error, { route, fatal: true });
  }, [error, route]);
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, backgroundColor: '#FAFAF7', gap: 12 }}>
      <Text style={{ fontSize: 20, fontWeight: '700', color: '#1A1A1A', textAlign: 'center', writingDirection: 'rtl' }}>حدث خطأ غير متوقع</Text>
      <Text style={{ fontSize: 15, color: '#555', textAlign: 'center', writingDirection: 'rtl' }}>أُبلغ فريق وصّلي. حاول مجددًا.</Text>
      <Text style={{ fontSize: 18, fontWeight: '700', color: '#1A1A1A', textAlign: 'center', marginTop: 12, writingDirection: 'ltr' }}>Something went wrong</Text>
      <Text style={{ fontSize: 15, color: '#555', textAlign: 'center', writingDirection: 'ltr' }}>The Wasly team has been told. Please try again.</Text>
      <Pressable
        accessibilityRole="button"
        onPress={() => retry()}
        style={({ pressed }) => ({ marginTop: 20, paddingVertical: 14, paddingHorizontal: 28, borderRadius: 14, backgroundColor: pressed ? '#B8DE2F' : '#CCF23D' })}
      >
        <Text style={{ fontSize: 16, fontWeight: '700', color: '#1A1A1A' }}>{I18nManager.isRTL ? 'حاول مجددًا · Try again' : 'Try again · حاول مجددًا'}</Text>
      </Pressable>
    </View>
  );
}
