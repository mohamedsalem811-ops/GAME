import { cookies } from 'next/headers';
import { DEFAULT_LANGUAGE, Language, LANGUAGES, MessageKey, translate } from '@wasly/shared';

export const LANG_COOKIE = 'wasly_lang';

export async function getLanguage(): Promise<Language> {
  const value = (await cookies()).get(LANG_COOKIE)?.value;
  return (LANGUAGES as readonly string[]).includes(value ?? '') ? (value as Language) : DEFAULT_LANGUAGE;
}

export async function getT() {
  const lang = await getLanguage();
  return { lang, t: (key: MessageKey, params?: Record<string, string>) => translate(lang, key, params) };
}
