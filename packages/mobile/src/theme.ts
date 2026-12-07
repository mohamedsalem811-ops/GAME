import { lightColors, fonts } from './ds/tokens';

/** Older static colours used by the login screens; new screens use useTheme(). */
export const colors = {
  brand: lightColors.brand,
  brandDark: lightColors.brandPressed,
  accent: lightColors.accent,
  background: lightColors.background,
  card: lightColors.surface,
  text: lightColors.text,
  muted: lightColors.textMuted,
  border: lightColors.border,
  danger: lightColors.danger,
  onBrand: lightColors.onBrand,
  /** The main button: hi-vis volt with ink text. */
  button: lightColors.accent,
  buttonPressed: lightColors.accentPressed,
  onButton: lightColors.onAccent,
} as const;

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;
export const radius = { md: 12, lg: 16 } as const;
export const fontSize = { body: 16, small: 14, title: 24, brand: 34 } as const;
export { fonts };
