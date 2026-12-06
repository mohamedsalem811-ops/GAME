import { Pressable } from 'react-native';
import { router } from 'expo-router';
import { ReactNode } from 'react';
import { Txt, useTheme } from '../ds';
import { TopBar as BaseTopBar } from '../ds/form';
import { radii, space } from '../ds/tokens';
import { useL } from './copy';

export { Field, Section, Toggle } from '../ds/form';

/** Screen title with a back button; prototypes go back to their hub. */
export function TopBar(props: { title: string; right?: ReactNode }) {
  return <BaseTopBar {...props} home="/proto" />;
}

/** Prototype-only control: moves the sample order to its next step. Marked so testers know it is not part of the app. */
export function ProtoNext({ onPress, label }: { onPress: () => void; label?: string }) {
  const { colors } = useTheme();
  const { L } = useL();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label ?? L('النموذج: الخطوة التالية', 'Prototype: next step')}
      style={{
        alignSelf: 'center',
        borderWidth: 1,
        borderStyle: 'dashed',
        borderColor: colors.textMuted,
        borderRadius: radii.pill,
        paddingHorizontal: space.lg,
        minHeight: 40,
        justifyContent: 'center',
      }}
    >
      <Txt variant="label" tone="muted">
        {label ?? L('النموذج: الخطوة التالية', 'Prototype: next step')}
      </Txt>
    </Pressable>
  );
}
