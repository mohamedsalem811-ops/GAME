import { View } from 'react-native';
import { DriverCollectionView, toLyd } from '@wasly/shared';
import { Card, Icon, Row, StatusBadge, Txt, useTheme } from '../ds';
import { space } from '../ds/tokens';
import { useL } from '../i18n';
import { dayTime } from '../money';

const NOTICE: Record<1 | 2 | 3, [string, string]> = {
  1: ['التنبيه الأول', 'First notice'],
  2: ['التنبيه الثاني', 'Second notice'],
  3: ['التنبيه الأخير', 'Final notice'],
};

/**
 * The payment notices for cash not handed in on time, each with the time it was sent, as the
 * contract says (clause 6). Shown on the work screen above everything else.
 */
export function CollectionCard({ c, onOpen }: { c: DriverCollectionView; onOpen: () => void }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const last = c.notices[c.notices.length - 1];
  const headline =
    c.status === 'plan'
      ? L('اتفقت مع المكتب على خطة سداد', 'You agreed a payment plan with the office')
      : c.status === 'notices'
        ? L(`عليك ${toLyd(c.owed)} د.ل أمانة تحصيل متأخرة`, `You owe ${toLyd(c.owed)} LYD of collected cash, late`)
        : L('حسابك موقوف لعدم سداد أمانة التحصيل', 'Your account is suspended for unpaid collected cash');

  return (
    <Card onPress={onOpen} style={{ backgroundColor: colors.dangerSoft, borderColor: colors.danger }}>
      <Row>
        <Icon name="cash" color={colors.danger} />
        <View style={{ flex: 1, gap: space.xs }}>
          <Txt variant="bodyStrong" accessibilityLiveRegion="polite">{headline}</Txt>
          {c.status === 'plan' && c.plan ? <Txt variant="small">{c.plan}</Txt> : null}
          {c.status === 'notices' && last?.number === 3 && last.deadline ? (
            <Txt variant="small">
              {L(
                `سلّمها في المكتب قبل ${dayTime(last.deadline, lang)}، وإلا يُوقف حسابك ونتخذ الإجراءات القانونية وفق العقد.`,
                `Hand it in at the office by ${dayTime(last.deadline, lang)}, or your account is suspended and we take legal action under the contract.`,
              )}
            </Txt>
          ) : c.status === 'notices' ? (
            <Txt variant="small">{L('سلّمها في المكتب. السداد الكامل يوقف التنبيهات.', 'Hand it in at the office. Paying it all stops the notices.')}</Txt>
          ) : null}
        </View>
      </Row>
      <View style={{ gap: space.xs, marginTop: space.sm }}>
        {c.notices.map((n) => (
          <Row key={n.number} style={{ justifyContent: 'space-between' }}>
            <StatusBadge tone="problem" label={L(...NOTICE[n.number])} />
            <Txt variant="small" tone="muted">
              {dayTime(n.sentAt, lang)} · {toLyd(n.amount)} {L('د.ل', 'LYD')}
            </Txt>
          </Row>
        ))}
      </View>
    </Card>
  );
}
