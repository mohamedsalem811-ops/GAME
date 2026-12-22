import { ReactNode } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Icon, IconButton, Row, Screen, Txt, useTheme } from './ds';
import { radii, space } from './ds/tokens';
import { useL } from './i18n';

/** Every practice step wears this: nobody may take it for a real order. */
export function PracticeFrame({ step, steps, title, text, footer, children }: { step: number; steps: number; title: string; text: string; footer?: ReactNode; children?: ReactNode }) {
  const { L } = useL();
  const { colors } = useTheme();
  return (
    <Screen footer={footer}>
      <Row style={{ backgroundColor: colors.warningSoft, borderRadius: radii.lg, paddingHorizontal: space.md }}>
        <Icon name="alert" color={colors.warning} />
        <Txt variant="bodyStrong" style={{ flex: 1 }}>{L('تدريب، ليس طلبًا حقيقيًا', 'Practice, not a real order')}</Txt>
        <IconButton icon="close" tone="muted" label={L('أغلق التدريب', 'Close practice')} onPress={() => (router.canGoBack() ? router.back() : router.replace('/home' as never))} />
      </Row>
      <View style={{ gap: space.xs }}>
        <Row gap={space.xs} accessibilityLabel={L(`الخطوة ${step} من ${steps}`, `Step ${step} of ${steps}`)} accessible>
          {Array.from({ length: steps }, (_, i) => (
            <View key={i} style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: i < step ? colors.brand : colors.border }} />
          ))}
        </Row>
        <Txt variant="title" accessibilityRole="header" accessibilityLiveRegion="polite">{title}</Txt>
        <Txt tone="muted">{text}</Txt>
      </View>
      {children}
    </Screen>
  );
}

/** One line of a sample order. */
export function PracticeLine({ label, value, ltr }: { label: string; value: string; ltr?: boolean }) {
  return (
    <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
      <Txt tone="muted">{label}</Txt>
      <Txt variant="bodyStrong" style={[{ flexShrink: 1 }, ltr ? { writingDirection: 'ltr' } : null]}>{value}</Txt>
    </Row>
  );
}
