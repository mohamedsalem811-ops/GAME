import Svg, { Circle, G, Path, Rect } from 'react-native-svg';
import { Text, View } from 'react-native';
import { BRAND_COLORS as C, MARK_PATHS as M } from '@wasly/shared';
import { useTheme } from './theme';
import { svgA11y } from './svg-a11y';
import { fonts } from './tokens';

/**
 * The Wasly mark, "The Waw Wheel": the و of وصّلي as a wheel in motion.
 * Same geometry as design/brand/marks.mjs.
 */
export function Mark({
  size = 48,
  wheel,
  hub,
  speed,
  label,
}: {
  size?: number;
  wheel?: string;
  hub?: string;
  speed?: string;
  label?: string;
}) {
  const { colors, dark } = useTheme();
  const w = wheel ?? (dark ? C.volt : C.ink);
  return (
    <Svg width={size} height={size} viewBox={M.viewBox} {...svgA11y(label)}>
      <MarkShapes wheel={w} hub={hub ?? colors.brand} speed={speed ?? colors.brand} />
    </Svg>
  );
}

function MarkShapes({ wheel, hub, speed }: { wheel: string; hub: string; speed: string }) {
  return (
    <>
      <Circle cx={M.tyre.cx} cy={M.tyre.cy} r={M.tyre.r} fill="none" stroke={wheel} strokeWidth={M.width} />
      <Path d={M.road} fill="none" stroke={wheel} strokeWidth={M.width} strokeLinecap="round" />
      <Circle cx={M.hub.cx} cy={M.hub.cy} r={M.hub.r} fill={hub} />
      <Path d={M.speed} stroke={speed} strokeWidth={M.speedWidth} strokeLinecap="round" />
    </>
  );
}

/** App icon look: volt wheel on ink for sellers, ink wheel on volt for drivers. */
export function MarkTile({ size = 64, variant = 'seller' }: { size?: number; variant?: 'seller' | 'driver' }) {
  const seller = variant === 'seller';
  const fg = seller ? C.volt : C.ink;
  return (
    <Svg width={size} height={size} viewBox="0 0 120 120" {...svgA11y()}>
      <Rect width="120" height="120" rx="28" fill={seller ? C.ink : C.volt} />
      {/* A group, not a nested Svg: iOS ignores a nested Svg's x and y. */}
      <G transform="translate(13 13) scale(0.7833)">
        <MarkShapes wheel={fg} hub={C.white} speed={fg} />
      </G>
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
      {onDark ? <Mark size={size} wheel={C.volt} hub={C.white} speed={C.volt} /> : <Mark size={size} />}
      <View>
        <Text style={{ fontFamily: fonts.bold, fontSize: size * 0.62, lineHeight: size * 0.9, color: fg }}>وصّلي</Text>
        {latin ? (
          <Text
            style={{
              fontFamily: fonts.semibold,
              fontSize: size * 0.24,
              letterSpacing: size * 0.05,
              color: onDark ? C.volt : colors.brand,
            }}
          >
            WASLY
          </Text>
        ) : null}
      </View>
    </View>
  );
}
