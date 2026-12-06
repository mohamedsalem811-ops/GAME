import { Platform } from 'react-native';

/**
 * Accessibility props for react-native-svg. On the web they must be ARIA
 * attributes; native props would end up as unknown DOM attributes.
 */
export function svgA11y(label?: string): Record<string, unknown> {
  if (Platform.OS === 'web') return label ? { role: 'img', 'aria-label': label } : { 'aria-hidden': true };
  return label
    ? { accessible: true, accessibilityLabel: label }
    : { accessibilityElementsHidden: true, importantForAccessibility: 'no-hide-descendants' };
}

/** Whether the page runs right to left (web only; native uses I18nManager). */
export function webIsRtl(): boolean {
  return Platform.OS === 'web' && typeof document !== 'undefined' && document.documentElement.dir === 'rtl';
}
