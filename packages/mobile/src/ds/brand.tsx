import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { Text, View } from 'react-native';
import { useTheme } from './theme';
import { svgA11y } from './svg-a11y';
import { fonts } from './tokens';

/**
 * The Wasly mark, "The Shadda Route": the shadda of وصّلي as a delivery route
 * ending in a drop pin. Same geometry as design/brand/marks.mjs.
 */
export function Mark({
  size = 48,
  route,
  pin,
  hole,
  label,
}: {
  size?: number;
  route?: string;
  pin?: string;
  hole?: string;
  label?: string;
}) {
  const { colors } = useTheme();
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      {...svgA11y(label)}
    >
      <Path
        d="M16 74 C16 52 34 52 38 68 C42 84 58 84 62 66 C66 48 80 50 84 64"
        fill="none"
        stroke={route ?? colors.brand}
        strokeWidth={11}
        strokeLinecap="round"
      />
      <Circle cx="16" cy="80" r="8" fill={route ?? colors.brand} />
      <Path d="M96 84 C88 72 80 64 80 47 A16 16 0 1 1 112 47 C112 64 104 72 96 84 Z" fill={pin ?? colors.accent} />
      <Circle cx="96" cy="47" r="6" fill={hole ?? colors.surface} />
    </Svg>
  );
}

/** App icon look: the mark on a rounded tile (teal for sellers, saffron for drivers). */
export function MarkTile({ size = 64, variant = 'seller' }: { size?: number; variant?: 'seller' | 'driver' }) {
  const bg = variant === 'seller' ? '#0F766E' : '#F59E0B';
  return (
    <Svg width={size} height={size} viewBox="0 0 120 120" {...svgA11y()}>
      <Rect width="120" height="120" rx="28" fill={bg} />
      <Path
        d="M29 74 C29 58 42 58 45 70 C48 82 60 82 63 68 C66 54 76 56 79 66"
        fill="none"
        stroke={variant === 'seller' ? '#FFFFFF' : '#0B2F2C'}
        strokeWidth={8.5}
        strokeLinecap="round"
      />
      <Circle cx="29" cy="78.5" r="6.2" fill={variant === 'seller' ? '#FFFFFF' : '#0B2F2C'} />
      <Path
        d="M88 81 C82 72 76 66 76 53 A12 12 0 1 1 100 53 C100 66 94 72 88 81 Z"
        fill={variant === 'seller' ? '#F59E0B' : '#FFFFFF'}
      />
      <Circle cx="88" cy="53" r="4.6" fill={bg} />
    </Svg>
  );
}

/** Mark plus the Arabic name, with the Latin name under it. */
export function Logo({
  size = 48,
  onDark,
  latin = true,
}: {
  size?: number;
  onDark?: boolean;
  latin?: boolean;
}) {
  const { colors } = useTheme();
  const fg = onDark ? '#FFFFFF' : colors.text;
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel="وصّلي Wasly"
      style={{ flexDirection: 'row', alignItems: 'center', gap: size * 0.25 }}
    >
      <Mark size={size} route={onDark ? '#FFFFFF' : undefined} hole={onDark ? colors.hero : undefined} />
      <View>
        <Text style={{ fontFamily: fonts.bold, fontSize: size * 0.62, lineHeight: size * 0.9, color: fg }}>وصّلي</Text>
        {latin ? (
          <Text
            style={{
              fontFamily: fonts.semibold,
              fontSize: size * 0.24,
              letterSpacing: size * 0.05,
              color: onDark ? colors.onHeroMuted : colors.brand,
            }}
          >
            WASLY
          </Text>
        ) : null}
      </View>
    </View>
  );
}
