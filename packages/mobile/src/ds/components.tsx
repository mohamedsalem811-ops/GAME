import { ReactNode, useState } from 'react';
import {
  ActivityIndicator,
  LayoutChangeEvent,
  Pressable,
  ScrollView,
  ScrollViewProps,
  StyleProp,
  Text,
  TextProps,
  View,
  ViewProps,
  ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withSpring, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import * as Haptics from 'expo-haptics';
import { Icon, IconName } from './icons';
import { useLayoutRtl } from './direction';
import { useTheme } from './theme';
import { fonts, radii, space, touch, type, TypeVariant } from './tokens';
import type { ThemeColors } from './tokens';

type Tone = 'default' | 'muted' | 'brand' | 'accent' | 'success' | 'warning' | 'danger' | 'onHero' | 'onHeroMuted';

function toneColor(colors: ThemeColors, tone: Tone): string {
  switch (tone) {
    case 'muted':
      return colors.textMuted;
    case 'brand':
      return colors.brand;
    case 'accent':
      return colors.accent;
    case 'success':
      return colors.success;
    case 'warning':
      return colors.warning;
    case 'danger':
      return colors.danger;
    case 'onHero':
      return colors.onHero;
    case 'onHeroMuted':
      return colors.onHeroMuted;
    default:
      return colors.text;
  }
}

/** Text in the Wasly type scale. */
export function Txt({
  variant = 'body',
  tone = 'default',
  style,
  ...props
}: TextProps & { variant?: TypeVariant; tone?: Tone }) {
  const { colors } = useTheme();
  return <Text {...props} style={[type[variant], { color: toneColor(colors, tone), textAlign: 'auto' }, style]} />;
}

/** Numbers, phone numbers and codes read left to right inside Arabic text. */
export function Ltr({ children }: { children: ReactNode }) {
  return <Text style={{ writingDirection: 'ltr' }}>{children}</Text>;
}

export function Screen({
  children,
  scroll = true,
  padded = true,
  footer,
  refreshControl,
}: {
  children: ReactNode;
  scroll?: boolean;
  padded?: boolean;
  /** Pull to refresh, for screens that show live data. */
  refreshControl?: ScrollViewProps['refreshControl'];
  /** Stays at the bottom, above the keyboard: the one main action. */
  footer?: ReactNode;
}) {
  const { colors } = useTheme();
  const content = { padding: padded ? space.lg : 0, gap: space.lg, paddingBottom: space.xxl };
  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.background }} edges={['top', 'left', 'right', 'bottom']}>
      {scroll ? (
        <ScrollView contentContainerStyle={content} keyboardShouldPersistTaps="handled" refreshControl={refreshControl}>
          {children}
        </ScrollView>
      ) : (
        <View style={[{ flex: 1 }, content]}>{children}</View>
      )}
      {footer ? (
        <View
          style={{
            padding: space.lg,
            paddingTop: space.md,
            borderTopWidth: 1,
            borderColor: colors.border,
            backgroundColor: colors.surface,
            gap: space.sm,
          }}
        >
          {footer}
        </View>
      ) : null}
    </SafeAreaView>
  );
}

type ButtonVariant = 'primary' | 'accent' | 'secondary' | 'ghost' | 'danger';

export function Button({
  title,
  onPress,
  variant = 'primary',
  icon,
  disabled,
  busy,
  large,
  huge,
  hint,
  onLongPress,
}: {
  title: string;
  onPress: () => void;
  /** A second, rarer action; say so in `hint` and on the screen. */
  onLongPress?: () => void;
  /** For a driver on the road: taller than the 64-point target, with larger words. */
  huge?: boolean;
  variant?: ButtonVariant;
  icon?: IconName;
  disabled?: boolean;
  busy?: boolean;
  large?: boolean;
  hint?: string;
}) {
  const { colors } = useTheme();
  const inactive = disabled || busy;
  const look: Record<ButtonVariant, { bg: string; pressed: string; fg: string; border?: string }> = {
    // The main action wears hi-vis volt; brand olive is for text and lines.
    primary: { bg: colors.accent, pressed: colors.accentPressed, fg: colors.onAccent },
    accent: { bg: colors.accent, pressed: colors.accentPressed, fg: colors.onAccent },
    secondary: { bg: colors.surface, pressed: colors.surfaceMuted, fg: colors.brand, border: colors.border },
    ghost: { bg: 'transparent', pressed: colors.surfaceMuted, fg: colors.brand },
    danger: { bg: colors.dangerSoft, pressed: colors.dangerSoft, fg: colors.danger },
  };
  const l = look[variant];
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync().catch(() => undefined);
        onPress();
      }}
      onLongPress={onLongPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityHint={hint}
      accessibilityState={{ disabled: !!inactive, busy: !!busy }}
      style={({ pressed }) => ({
        minHeight: huge ? touch.huge : large ? touch.large : touch.min,
        borderRadius: radii.md,
        backgroundColor: pressed ? l.pressed : l.bg,
        borderWidth: l.border ? 1 : 0,
        borderColor: l.border,
        paddingHorizontal: space.lg,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: space.sm,
        opacity: inactive ? 0.55 : 1,
      })}
    >
      {busy ? (
        <ActivityIndicator color={l.fg} />
      ) : (
        <>
          {icon ? <Icon name={icon} color={l.fg} size={huge ? 32 : large ? 24 : 20} /> : null}
          <Text style={[type.button, { color: l.fg }, large && { fontSize: 19 }, huge && { fontSize: 24, lineHeight: 34 }]}>{title}</Text>
        </>
      )}
    </Pressable>
  );
}

/** A round button with only an icon: always give it a label. */
export function IconButton({
  icon,
  label,
  onPress,
  tone = 'brand',
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  tone?: 'brand' | 'muted' | 'onHero';
}) {
  const { colors } = useTheme();
  const fg = tone === 'onHero' ? colors.onHero : tone === 'muted' ? colors.textMuted : colors.brand;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={4}
      style={({ pressed }) => ({
        width: touch.min,
        height: touch.min,
        borderRadius: radii.pill,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: pressed ? colors.surfaceMuted : 'transparent',
      })}
    >
      <Icon name={icon} color={fg} />
    </Pressable>
  );
}

export function Card({
  children,
  style,
  onPress,
  label,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  onPress?: () => void;
  label?: string;
}) {
  const { colors } = useTheme();
  const base: ViewStyle = {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: space.lg,
    gap: space.sm,
  };
  if (!onPress) return <View style={[base, style]}>{children}</View>;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={({ pressed }) => [base, pressed && { backgroundColor: colors.surfaceMuted }, style]}
    >
      {children}
    </Pressable>
  );
}

/** A choice in a row of options (parcel size, who pays, vehicle). */
export function Chip({
  label,
  selected,
  onPress,
  children,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
  children?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => {
        Haptics.selectionAsync().catch(() => undefined);
        onPress();
      }}
      accessibilityRole="radio"
      accessibilityLabel={label}
      accessibilityState={{ selected, checked: selected }}
      style={{
        minHeight: touch.min,
        minWidth: touch.min,
        paddingHorizontal: space.md,
        paddingVertical: space.sm,
        borderRadius: radii.md,
        borderWidth: selected ? 2 : 1,
        borderColor: selected ? colors.brand : colors.border,
        backgroundColor: selected ? colors.brandSoft : colors.surface,
        alignItems: 'center',
        justifyContent: 'center',
        gap: space.xs,
      }}
    >
      {children}
      <Text style={[type.label, { color: selected ? colors.brand : colors.text }]}>{label}</Text>
    </Pressable>
  );
}

export type StatusTone = 'waiting' | 'moving' | 'done' | 'problem' | 'info';

/** Status: always an icon and a word, never colour alone. */
export function StatusBadge({ tone, label }: { tone: StatusTone; label: string }) {
  const { colors } = useTheme();
  const map: Record<StatusTone, { fg: string; bg: string; icon: IconName }> = {
    waiting: { fg: colors.warning, bg: colors.warningSoft, icon: 'clock' },
    moving: { fg: colors.brand, bg: colors.brandSoft, icon: 'scooter' },
    done: { fg: colors.success, bg: colors.successSoft, icon: 'check' },
    problem: { fg: colors.danger, bg: colors.dangerSoft, icon: 'alert' },
    info: { fg: colors.info, bg: colors.infoSoft, icon: 'bell' },
  };
  const m = map[tone];
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: space.xs,
        backgroundColor: m.bg,
        borderRadius: radii.pill,
        paddingVertical: space.xxs,
        paddingHorizontal: space.sm,
      }}
    >
      <Icon name={m.icon} color={m.fg} size={16} strokeWidth={2.4} />
      <Text style={[type.label, { color: m.fg }]}>{label}</Text>
    </View>
  );
}

/** Money in Libyan dinars, in the text colour; on ink hero blocks it can wear volt. */
export function Money({
  amount,
  lang,
  variant = 'number',
  tone = 'default',
}: {
  amount: number;
  lang: 'ar' | 'en';
  variant?: TypeVariant;
  tone?: Tone;
}) {
  const value = amount.toLocaleString('en', { maximumFractionDigits: 2 });
  return (
    <Txt variant={variant} tone={tone}>
      {lang === 'ar' ? `${value} د.ل` : `LYD ${value}`}
    </Txt>
  );
}

export function Row({ children, gap = space.sm, style, ...props }: ViewProps & { gap?: number }) {
  return (
    <View {...props} style={[{ flexDirection: 'row', alignItems: 'center', gap }, style]}>
      {children}
    </View>
  );
}

export function Divider() {
  const { colors } = useTheme();
  return <View style={{ height: 1, backgroundColor: colors.border }} />;
}

/**
 * The road line: how far an order has come, with the vehicle on it and the
 * drop pin at the end. The same on every screen. Runs in the reading direction.
 */
export function RoadLine({
  progress,
  stops,
  vehicle = 'scooter',
  onHero,
  label,
}: {
  /** 0 = just ordered, 1 = delivered. */
  progress: number;
  stops: string[];
  vehicle?: 'scooter' | 'car';
  onHero?: boolean;
  label: string;
}) {
  const { colors } = useTheme();
  const p = Math.max(0, Math.min(1, progress));
  const track = onHero ? 'rgba(255,255,255,0.25)' : colors.surfaceMuted;
  const fill = onHero ? colors.onHero : colors.brand;
  const reached = (i: number) => p >= i / (stops.length - 1) - 0.001;
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityValue={{ min: 0, max: 100, now: Math.round(p * 100) }} style={{ gap: space.xs }}>
      <View style={{ height: 40, justifyContent: 'center' }}>
        <View style={{ height: 6, borderRadius: 3, backgroundColor: track, flexDirection: 'row', overflow: 'hidden' }}>
          <View style={{ width: `${p * 100}%`, backgroundColor: fill }} />
        </View>
        <View style={{ position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          {stops.map((s, i) =>
            i === stops.length - 1 ? (
              <Icon key={s} name="pin" size={22} color={colors.accent} strokeWidth={2.6} />
            ) : (
              <View
                key={s}
                style={{
                  width: 12,
                  height: 12,
                  borderRadius: 6,
                  backgroundColor: reached(i) ? fill : track,
                  borderWidth: 2,
                  borderColor: onHero ? colors.hero : colors.surface,
                }}
              />
            ),
          )}
        </View>
        {p < 1 ? (
          <View style={{ position: 'absolute', left: 0, right: 0, flexDirection: 'row', alignItems: 'center' }}>
            <View style={{ flex: p }} />
            <View
              style={{
                width: 36,
                height: 36,
                marginHorizontal: -18,
                borderRadius: 18,
                backgroundColor: colors.accent,
                alignItems: 'center',
                justifyContent: 'center',
                borderWidth: 3,
                borderColor: onHero ? colors.hero : colors.surface,
              }}
            >
              <Icon name={vehicle} size={20} color={colors.onAccent} strokeWidth={2.2} />
            </View>
            <View style={{ flex: 1 - p }} />
          </View>
        ) : null}
      </View>
      <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
        {stops.map((s, i) => (
          <View
            key={s}
            style={{ flex: 1, alignItems: i === 0 ? 'flex-start' : i === stops.length - 1 ? 'flex-end' : 'center' }}
          >
            <Text
              style={[
                type.label,
                { color: onHero ? (reached(i) ? colors.onHero : colors.onHeroMuted) : reached(i) ? colors.text : colors.textMuted },
              ]}
            >
              {s}
            </Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/**
 * Swipe to confirm (accept an offer, hand over cash). A swipe is hard to do by
 * accident in a pocket. Screen readers get a plain "activate" action instead.
 */
export function SwipeToConfirm({ label, onConfirm, tone = 'accent' }: { label: string; onConfirm: () => void; tone?: 'accent' | 'brand' }) {
  const { colors } = useTheme();
  const rtl = useLayoutRtl();
  const [trackWidth, setTrackWidth] = useState(0);
  const x = useSharedValue(0);
  const thumb = 56;
  const max = Math.max(0, trackWidth - thumb - 8);
  const dir = rtl ? -1 : 1;
  const bg = tone === 'accent' ? colors.accent : colors.brand;
  const fg = tone === 'accent' ? colors.onAccent : colors.onBrand;

  const confirm = () => {
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
    onConfirm();
  };

  const pan = Gesture.Pan()
    .onUpdate((e) => {
      x.value = Math.max(0, Math.min(max, e.translationX * dir));
    })
    .onEnd(() => {
      if (x.value > max * 0.8) {
        x.value = withTiming(max, { duration: 120 });
        scheduleOnRN(confirm);
      } else {
        x.value = withSpring(0);
      }
    });

  const thumbStyle = useAnimatedStyle(() => ({ transform: [{ translateX: x.value * dir }] }));

  return (
    <View
      onLayout={(e: LayoutChangeEvent) => setTrackWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityActions={[{ name: 'activate', label }]}
      onAccessibilityAction={(e) => e.nativeEvent.actionName === 'activate' && confirm()}
      style={{
        height: thumb + 8,
        borderRadius: radii.pill,
        backgroundColor: bg,
        padding: 4,
        flexDirection: 'row',
        alignItems: 'center',
      }}
    >
      <View style={{ position: 'absolute', left: 0, right: 0, alignItems: 'center' }}>
        <Text style={[type.button, { color: fg }]}>{label}</Text>
      </View>
      <GestureDetector gesture={pan}>
        <Animated.View
          testID="swipe-thumb"
          style={[
            {
              width: thumb,
              height: thumb,
              borderRadius: thumb / 2,
              backgroundColor: colors.surface,
              alignItems: 'center',
              justifyContent: 'center',
            },
            thumbStyle,
          ]}
        >
          <Icon name="forward" color={bg} size={28} strokeWidth={2.6} rtl={rtl} />
        </Animated.View>
      </GestureDetector>
    </View>
  );
}

