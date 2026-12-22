/**
 * Wasly design tokens. Every screen takes colours, spacing and type from here,
 * never hard-coded values. Status colours always travel with an icon and a word.
 */

export const palette = {
  volt: '#CCF23D',
  voltPressed: '#B9DE2C',
  voltBright: '#DDF76B',
  voltSoft: '#F1F8D2',
  olive: '#3E5C0A',
  olivePressed: '#2F4708',
  ink: '#12160F',
  ink900: '#0B0E09',
  slate: '#596052',
  mist: '#E4E6DE',
  paper: '#F4F3EE',
  white: '#FFFFFF',
  amber700: '#B45309',
  amber300: '#FCD34D',
  green600: '#15803D',
  green300: '#4ADE80',
  red700: '#B91C1C',
  red300: '#F87171',
  blue600: '#1D4ED8',
  blue300: '#93C5FD',
} as const;

export interface ThemeColors {
  /** Screen background: mostly white, the brand colour is only a touch. */
  background: string;
  /** Cards and sheets. */
  surface: string;
  /** Quiet fills: chips, inputs, the road line's track. */
  surfaceMuted: string;
  border: string;
  text: string;
  textMuted: string;
  /** Brand as text and lines: links, icons, the road line. Olive by day, volt by night. */
  brand: string;
  brandPressed: string;
  onBrand: string;
  /** Selected chips and tabs. */
  brandSoft: string;
  /** Hi-vis volt: the main button on a screen, highlights, money. */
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
  /** Hero blocks (today's money, the offer card): ink. */
  hero: string;
  onHero: string;
  onHeroMuted: string;
}

export const lightColors: ThemeColors = {
  background: palette.white,
  surface: palette.white,
  surfaceMuted: '#F3F4EF',
  border: palette.mist,
  text: palette.ink,
  textMuted: palette.slate,
  brand: palette.olive,
  brandPressed: palette.olivePressed,
  onBrand: palette.white,
  brandSoft: palette.voltSoft,
  accent: palette.volt,
  accentPressed: palette.voltPressed,
  onAccent: palette.ink,
  accentSoft: palette.voltSoft,
  success: palette.green600,
  successSoft: '#DCFCE7',
  warning: palette.amber700,
  warningSoft: '#FEF3C7',
  danger: palette.red700,
  dangerSoft: '#FEE2E2',
  info: palette.blue600,
  infoSoft: '#DBEAFE',
  hero: palette.ink,
  onHero: palette.white,
  onHeroMuted: '#C8D0B8',
};

export const darkColors: ThemeColors = {
  background: palette.ink900,
  surface: '#161B12',
  surfaceMuted: '#20261A',
  border: '#2E3627',
  text: '#F1F4EA',
  textMuted: '#A9B09F',
  brand: palette.volt,
  brandPressed: palette.voltBright,
  onBrand: palette.ink,
  brandSoft: '#263016',
  accent: palette.volt,
  accentPressed: palette.voltBright,
  onAccent: palette.ink,
  accentSoft: '#263016',
  success: palette.green300,
  successSoft: '#123A24',
  warning: palette.amber300,
  warningSoft: '#3A2E10',
  danger: palette.red300,
  dangerSoft: '#3D1616',
  info: palette.blue300,
  infoSoft: '#16264A',
  hero: '#1A2014',
  onHero: palette.white,
  onHeroMuted: '#C8D0B8',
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
export const touch = { min: 48, large: 64, huge: 80 } as const;
