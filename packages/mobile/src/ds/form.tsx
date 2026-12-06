import { ReactNode } from 'react';
import { Pressable, Text, TextInput, TextInputProps, View } from 'react-native';
import { router } from 'expo-router';
import { IconButton, Row, Txt } from './components';
import { Icon } from './icons';
import { useTheme } from './theme';
import { fonts, radii, space, touch, type } from './tokens';
import { useL } from '../i18n';

/** Screen title with a back button. */
export function TopBar({ title, right, home }: { title: string; right?: ReactNode; home?: string }) {
  const { L } = useL();
  return (
    <Row style={{ justifyContent: 'space-between', marginHorizontal: -space.sm }}>
      <Row gap={space.xs}>
        <IconButton
          icon="back"
          label={L('رجوع', 'Back')}
          onPress={() => (router.canGoBack() ? router.back() : router.replace((home ?? '/') as never))}
        />
        <Txt variant="title" accessibilityRole="header">
          {title}
        </Txt>
      </Row>
      {right}
    </Row>
  );
}

export function Field({
  label,
  ltr,
  hint,
  grow,
  ...props
}: TextInputProps & { label: string; ltr?: boolean; hint?: string; /** Share a Row's width with the fields beside it. */ grow?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.xs, flex: grow ? 1 : undefined }}>
      <Txt variant="label">{label}</Txt>
      <TextInput
        placeholderTextColor={colors.textMuted}
        accessibilityLabel={label}
        accessibilityHint={hint}
        {...props}
        style={{
          minHeight: touch.min,
          borderWidth: 1,
          borderColor: colors.border,
          borderRadius: radii.md,
          paddingHorizontal: space.md,
          backgroundColor: colors.surface,
          color: colors.text,
          fontFamily: fonts.regular,
          fontSize: 17,
          writingDirection: ltr ? 'ltr' : undefined,
          textAlign: ltr ? 'left' : undefined,
        }}
      />
      {hint ? <Txt variant="label" tone="muted">{hint}</Txt> : null}
    </View>
  );
}

/** A yes/no row that reads as a checkbox to screen readers. */
export function Toggle({ label, detail, value, onChange }: { label: string; detail?: string; value: boolean; onChange: (v: boolean) => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={() => onChange(!value)}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: value }}
      accessibilityLabel={label}
      style={{ flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: touch.min }}
    >
      <View
        style={{
          width: 28,
          height: 28,
          borderRadius: radii.sm,
          borderWidth: 2,
          borderColor: value ? colors.brand : colors.border,
          backgroundColor: value ? colors.brand : colors.surface,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        {value ? <Icon name="check" color={colors.onBrand} size={18} strokeWidth={3} /> : null}
      </View>
      <View style={{ flex: 1 }}>
        <Txt variant="bodyStrong">{label}</Txt>
        {detail ? <Txt variant="small" tone="muted">{detail}</Txt> : null}
      </View>
    </Pressable>
  );
}

export function Section({ title, children, count }: { title: string; children: ReactNode; count?: number }) {
  const { colors } = useTheme();
  return (
    <View style={{ gap: space.sm }}>
      <Row>
        <Txt variant="heading" accessibilityRole="header">
          {title}
        </Txt>
        {count !== undefined ? (
          <View style={{ backgroundColor: colors.surfaceMuted, borderRadius: radii.pill, paddingHorizontal: space.sm }}>
            <Text style={[type.label, { color: colors.textMuted }]}>{count}</Text>
          </View>
        ) : null}
      </Row>
      {children}
    </View>
  );
}

