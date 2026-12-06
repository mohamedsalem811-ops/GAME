import { I18nManager, Platform } from 'react-native';
import { isRtl } from '@wasly/shared';
import { useI18n } from '../i18n';

/**
 * Whether the layout runs right to left. Flex rows flip on their own; this is
 * only for gestures and transforms, which are physical. On phones the layout
 * follows I18nManager; on the web it follows the page's language.
 */
export function useLayoutRtl(): boolean {
  const { lang } = useI18n();
  return Platform.OS === 'web' ? isRtl(lang) : I18nManager.isRTL;
}
