import { createContext, ReactNode, useContext, useMemo, useState } from 'react';
import { useColorScheme } from 'react-native';
import {
  IBMPlexSansArabic_400Regular,
  IBMPlexSansArabic_500Medium,
  IBMPlexSansArabic_600SemiBold,
  IBMPlexSansArabic_700Bold,
  useFonts,
} from '@expo-google-fonts/ibm-plex-sans-arabic';
import { darkColors, lightColors, ThemeColors } from './tokens';

export type SchemePreference = 'system' | 'light' | 'dark';

interface ThemeValue {
  colors: ThemeColors;
  dark: boolean;
  preference: SchemePreference;
  setPreference: (p: SchemePreference) => void;
}

const ThemeContext = createContext<ThemeValue | null>(null);

/** Light and dark themes, following the phone unless the user picks one. */
export function ThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [preference, setPreference] = useState<SchemePreference>('system');
  const dark = preference === 'system' ? system === 'dark' : preference === 'dark';
  const value = useMemo(
    () => ({ colors: dark ? darkColors : lightColors, dark, preference, setPreference }),
    [dark, preference],
  );
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeValue {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useTheme must be used inside ThemeProvider');
  return value;
}

/** Loads IBM Plex Sans Arabic. Returns true once the fonts are ready. */
export function useWaslyFonts(): boolean {
  const [loaded, error] = useFonts({
    IBMPlexSansArabic_400Regular,
    IBMPlexSansArabic_500Medium,
    IBMPlexSansArabic_600SemiBold,
    IBMPlexSansArabic_700Bold,
  });
  // If a font fails to load, carry on with the system font rather than a blank screen.
  return loaded || !!error;
}
