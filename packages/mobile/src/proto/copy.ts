import { useI18n } from '../i18n';

/** Prototype copy: Arabic first, English beside it. Real strings move to @wasly/shared in step 3. */
export function useL() {
  const { lang } = useI18n();
  return { lang, L: (ar: string, en: string) => (lang === 'ar' ? ar : en) };
}
