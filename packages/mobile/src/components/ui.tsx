import { ReactNode } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { colors, fonts, fontSize, radius, spacing } from '../theme';
import { Mark } from '../ds/brand';

export function Screen({ children }: { children: ReactNode }) {
  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export function Brand({ title, tagline }: { title: string; tagline: string }) {
  return (
    <View style={styles.brandBox}>
      <Mark size={88} />
      <Text style={styles.brand}>{title}</Text>
      <Text style={styles.muted}>{tagline}</Text>
    </View>
  );
}

export function Title({ children }: { children: ReactNode }) {
  return <Text style={styles.title}>{children}</Text>;
}

export function Body({ children, muted }: { children: ReactNode; muted?: boolean }) {
  return <Text style={[styles.body, muted && styles.muted]}>{children}</Text>;
}

export function ErrorText({ children }: { children: ReactNode }) {
  return children ? <Text style={styles.error} accessibilityRole="alert">{children}</Text> : null;
}

export function Field({ label, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        placeholderTextColor={colors.muted}
        {...props}
        accessibilityLabel={label}
        // Phone numbers and codes are always written left to right, even in Arabic.
        style={[styles.input, { writingDirection: 'ltr' }]}
      />
    </View>
  );
}

export function Button({
  title,
  onPress,
  disabled,
  busy,
  variant = 'primary',
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  busy?: boolean;
  variant?: 'primary' | 'link';
}) {
  const inactive = disabled || busy;
  if (variant === 'link') {
    return (
      <Pressable onPress={onPress} disabled={inactive} accessibilityRole="button" style={styles.linkButton}>
        <Text style={styles.linkText}>{title}</Text>
      </Pressable>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      disabled={inactive}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!inactive, busy: !!busy }}
      style={({ pressed }) => [styles.button, pressed && styles.buttonPressed, inactive && styles.buttonDisabled]}
    >
      {busy ? <ActivityIndicator color={colors.onButton} /> : <Text style={styles.buttonText}>{title}</Text>}
    </Pressable>
  );
}

export function Card({ children }: { children: ReactNode }) {
  return <View style={styles.card}>{children}</View>;
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { flexGrow: 1, padding: spacing.lg, gap: spacing.md, justifyContent: 'center' },
  brandBox: { alignItems: 'center', marginBottom: spacing.lg },
  brand: { fontSize: fontSize.brand, fontFamily: fonts.bold, lineHeight: 50, color: colors.text },
  title: { fontSize: fontSize.title, fontFamily: fonts.bold, lineHeight: 36, color: colors.text },
  body: { fontSize: fontSize.body, color: colors.text, lineHeight: 26, fontFamily: fonts.regular },
  muted: { color: colors.muted },
  error: { color: colors.danger, fontSize: fontSize.small, fontFamily: fonts.regular },
  field: { gap: spacing.xs },
  label: { fontSize: fontSize.small, fontFamily: fonts.semibold, color: colors.text },
  input: {
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    fontSize: 18,
    fontFamily: fonts.regular,
    backgroundColor: colors.card,
    color: colors.text,
  },
  button: {
    backgroundColor: colors.button,
    borderRadius: radius.md,
    paddingVertical: 14,
    alignItems: 'center',
    minHeight: 48,
    justifyContent: 'center',
  },
  buttonPressed: { backgroundColor: colors.buttonPressed },
  buttonDisabled: { opacity: 0.6 },
  buttonText: { color: colors.onButton, fontSize: fontSize.body, fontFamily: fonts.bold },
  linkButton: { paddingVertical: spacing.sm, alignItems: 'center', minHeight: 44, justifyContent: 'center' },
  linkText: { color: colors.brand, fontSize: fontSize.body, fontFamily: fonts.semibold },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
    gap: spacing.sm,
  },
});
