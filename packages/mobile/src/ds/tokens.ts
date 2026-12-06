/**
 * Wasly design tokens. Every screen takes colours, spacing and type from here,
 * never hard-coded values. Status colours always travel with an icon and a word.
 */

export const palette = {
  teal50: '#EAF5F3',
  teal100: '#CDEBE7',
  teal300: '#5FB9AE',
  teal400: '#2FA597',
  teal600: '#0F766E',
  teal700: '#115E59',
  night: '#0B2F2C',
  night900: '#071F1D',
  saffron300: '#FCD34D',
  saffron400: '#FBBF24',
  saffron500: '#F59E0B',
  saffron700: '#B45309',
  ink: '#14211F',
  slate: '#4A5A57',
  mist: '#DCE3E1',
  paper: '#F5F6F4',
  white: '#FFFFFF',
  green600: '#15803D',
  green300: '#4ADE80',
  red700: '#B91C1C',
  red300: '#F87171',
  blue600: '#1D4ED8',
  blue300: '#93C5FD',
} as const;

export interface ThemeColors {
  /** Screen background. */
  background: string;
  /** Cards and sheets. */
  surface: string;
  /** Quiet fills: chips, inputs, the road line's track. */
  surfaceMuted: string;
  border: string;
  text: string;
  textMuted: string;
  /** Wasly teal: brand, links, the road line. */
  brand: string;
  brandPressed: string;
  onBrand: string;
  brandSoft: string;
  /** Saffron: money and the one main action on a screen. */
  accent: string;
  accentPressed: string;
  onAccent: string;
  accentSoft: string;
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  dangerSoft: string;
  info: string;
  infoSoft: string;
  /** Hero blocks (today's money, the offer card). */
  hero: string;
  onHero: string;
  onHeroMuted: string;
}

export const lightColors: ThemeColors = {
  background: palette.paper,
  surface: palette.white,
  surfaceMuted: '#EDF1F0',
  border: palette.mist,
  text: palette.ink,
  textMuted: palette.slate,
  brand: palette.teal600,
  brandPressed: palette.teal700,
  onBrand: palette.white,
  brandSoft: palette.teal50,
  accent: palette.saffron500,
  accentPressed: '#D97706',
  onAccent: palette.night,
  accentSoft: '#FEF3C7',
  success: palette.green600,
  successSoft: '#DCFCE7',
  warning: palette.saffron700,
  warningSoft: '#FEF3C7',
  danger: palette.red700,
  dangerSoft: '#FEE2E2',
  info: palette.blue600,
  infoSoft: '#DBEAFE',
  hero: palette.teal700,
  onHero: palette.white,
  onHeroMuted: palette.teal100,
};

export const darkColors: ThemeColors = {
  background: palette.night900,
  surface: '#10302C',
  surfaceMuted: '#173B37',
  border: '#24504A',
  text: '#EEF5F4',
  textMuted: '#A9C2BE',
  brand: palette.teal300,
  brandPressed: palette.teal400,
  onBrand: palette.night900,
  brandSoft: '#123E39',
  accent: palette.saffron400,
  accentPressed: palette.saffron300,
  onAccent: palette.night900,
  accentSoft: '#3A2E10',
  success: palette.green300,
  successSoft: '#123A24',
  warning: palette.saffron300,
  warningSoft: '#3A2E10',
  danger: palette.red300,
  dangerSoft: '#3D1616',
  info: palette.blue300,
  infoSoft: '#16264A',
  hero: '#0E4A44',
  onHero: palette.white,
  onHeroMuted: palette.teal100,
};

export const space = { xxs: 2, xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32, xxxl: 48 } as const;
export const radii = { sm: 8, md: 12, lg: 16, xl: 24, pill: 999 } as const;

/** Font family names as loaded by useWaslyFonts(). IBM Plex Sans Arabic covers Arabic and Latin. */
export const fonts = {
  regular: 'IBMPlexSansArabic_400Regular',
  medium: 'IBMPlexSansArabic_500Medium',
  semibold: 'IBMPlexSansArabic_600SemiBold',
  bold: 'IBMPlexSansArabic_700Bold',
} as const;

/** Type scale. Arabic needs generous line height for its dots and marks. */
export const type = {
  display: { fontFamily: fonts.bold, fontSize: 40, lineHeight: 56 },
  title: { fontFamily: fonts.bold, fontSize: 24, lineHeight: 36 },
  heading: { fontFamily: fonts.semibold, fontSize: 18, lineHeight: 28 },
  body: { fontFamily: fonts.regular, fontSize: 16, lineHeight: 26 },
  bodyStrong: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 26 },
  small: { fontFamily: fonts.regular, fontSize: 14, lineHeight: 22 },
  label: { fontFamily: fonts.medium, fontSize: 13, lineHeight: 20 },
  button: { fontFamily: fonts.bold, fontSize: 17, lineHeight: 26 },
  number: { fontFamily: fonts.bold, fontSize: 28, lineHeight: 38 },
} as const;
export type TypeVariant = keyof typeof type;

/** Minimum touch target. Drivers use the app with gloves, in the sun, on a moving bike. */
export const touch = { min: 48, large: 64 } as const;
