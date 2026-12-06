import { createContext, ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { I18nManager, Platform } from 'react-native';
import * as Updates from 'expo-updates';
import { DEFAULT_LANGUAGE, isRtl, Language, MessageKey, translate } from '@wasly/shared';
import { storage } from './storage';

const LANG_KEY = 'wasly.lang';

interface I18nValue {
  lang: Language;
  t: (key: MessageKey, params?: Record<string, string>) => string;
  setLanguage: (lang: Language) => Promise<void>;
}

const I18nContext = createContext<I18nValue | null>(null);

/** Arabic (right-to-left) by default. Switching language reloads the app so the layout direction flips. */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Language | null>(null);

  useEffect(() => {
    storage.get(LANG_KEY).then((saved) => {
      const value: Language = saved === 'en' || saved === 'ar' ? saved : DEFAULT_LANGUAGE;
      applyDirection(value);
      setLang(value);
    });
  }, []);

  const setLanguage = useCallback(async (next: Language) => {
    await storage.set(LANG_KEY, next);
    setLang(next);
    applyDirection(next);
  }, []);

  const value = useMemo<I18nValue | null>(
    () => (lang ? { lang, setLanguage, t: (key, params) => translate(lang, key, params) } : null),
    [lang, setLanguage],
  );

  if (!value) return null;
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

function applyDirection(lang: Language) {
  const rtl = isRtl(lang);
  if (Platform.OS === 'web') {
    if (typeof document !== 'undefined') {
      document.documentElement.dir = rtl ? 'rtl' : 'ltr';
      document.documentElement.lang = lang;
    }
    return;
  }
  if (I18nManager.isRTL !== rtl) {
    I18nManager.allowRTL(rtl);
    I18nManager.forceRTL(rtl);
    // Layout direction only changes after a restart. Expo Go resets it, so test in a development build.
    Updates.reloadAsync().catch(() => undefined);
  }
}

export function useI18n(): I18nValue {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n must be used inside I18nProvider');
  return value;
}

/** Screen copy written in place, Arabic first: L('عربي', 'English'). */
export function useL() {
  const { lang } = useI18n();
  return { lang, L: (ar: string, en: string) => (lang === 'ar' ? ar : en) };
}
