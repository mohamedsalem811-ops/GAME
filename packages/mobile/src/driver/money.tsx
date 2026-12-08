import { RefreshControl, View } from 'react-native';
import { DriverMoney, errorMessage, toLyd } from '@wasly/shared';
import { Card, Icon, Money, Row, Screen, StatusBadge, TopBar, Txt, useTheme } from '../ds';
import { radii, space } from '../ds/tokens';
import { useAuth } from '../auth';
import { useL } from '../i18n';
import { useLoad } from '../seller/data';
import { dayTime, QrCode, StatementList } from '../money';

/**
 * The driver's money: cash held for Wasly and by when to hand it in, the code
 * the cash point office scans, earnings, and every entry.
 */
export function DriverMoneyScreen() {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const { request } = useAuth();
  const m = useLoad(() => request<DriverMoney>('/driver/money'));
  const d = m.data;

  return (
    <Screen refreshControl={<RefreshControl refreshing={m.loading} onRefresh={m.reload} tintColor={colors.brand} />}>
      <TopBar title={L('المال', 'Money')} home="/home" />
      {!d ? (
        m.error ? <Txt tone="danger">{errorMessage(lang, m.error)}</Txt> : <Txt tone="muted">{L('جارٍ التحميل…', 'Loading…')}</Txt>
      ) : (
        <>
          <View style={{ backgroundColor: d.blocked ? colors.dangerSoft : colors.hero, borderRadius: radii.xl, padding: space.xl, gap: space.sm }}>
            {d.blocked ? <StatusBadge tone="problem" label={L('العروض متوقفة', 'Offers stopped')} /> : null}
            <Txt variant="label" tone={d.blocked ? 'muted' : 'onHeroMuted'}>
              {d.owed >= 0 ? L('معك لوصّلي', 'You hold for Wasly') : L('لك عند وصّلي', 'Wasly owes you')}
            </Txt>
            <Money amount={toLyd(Math.abs(d.owed))} lang={lang} variant="display" tone={d.blocked ? 'default' : 'accent'} />
            <Txt tone={d.blocked ? 'default' : 'onHero'} accessibilityLiveRegion="polite">
              {d.blocked === 'limit'
                ? L(`تجاوزت حد ${toLyd(d.limit)} د.ل. سلّم النقد في المكتب لتعود العروض.`, `You are over the ${toLyd(d.limit)} LYD limit. Hand the cash in at the office to get offers again.`)
                : d.blocked === 'late'
                  ? L('انتهت مهلة تسليم النقد. سلّمه في المكتب لتعود العروض.', 'The time to hand in the cash is up. Hand it in at the office to get offers again.')
                  : d.dueBy
                    ? L(`سلّمه في المكتب قبل ${dayTime(d.dueBy, lang)}`, `Hand it in at the office by ${dayTime(d.dueBy, lang)}`)
                    : d.owed < 0
                      ? L('تستلمها من المكتب نقدًا.', 'Collect it in cash at the office.')
                      : L('لا شيء عليك الآن.', 'Nothing to hand in now.')}
            </Txt>
            {!d.blocked && d.owed > 0 ? (
              <Txt variant="small" tone="onHeroMuted">{L(`الحد ${toLyd(d.limit)} د.ل`, `Limit ${toLyd(d.limit)} LYD`)}</Txt>
            ) : null}
          </View>

          <Card>
            <Txt variant="bodyStrong">{L('في مكتب النقد', 'At the cash point')}</Txt>
            <Txt tone="muted">{L('أرِ هذا الرمز للموظف. يصلك إيصال برسالة نصية.', 'Show this code to the staff. You get a receipt by text message.')}</Txt>
            <QrCode value={d.qr} label={L('رمزك في مكتب النقد', 'Your cash point code')} />
            {d.cashPoint.address ? (
              <Row style={{ alignItems: 'flex-start' }}>
                <Icon name="pin" color={colors.brand} />
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyStrong">{d.cashPoint.address}</Txt>
                  {d.cashPoint.hours ? <Txt tone="muted">{d.cashPoint.hours}</Txt> : null}
                </View>
              </Row>
            ) : null}
          </Card>

          <Card>
            <Txt variant="bodyStrong">{L('أرباحك', 'Your earnings')}</Txt>
            <Row style={{ justifyContent: 'space-between' }}>
              {(
                [
                  [L('اليوم', 'Today'), d.earnings.today],
                  [L('7 أيام', '7 days'), d.earnings.week],
                  [L('30 يومًا', '30 days'), d.earnings.month],
                ] as [string, number][]
              ).map(([label, n]) => (
                <View key={label} style={{ alignItems: 'center', flex: 1 }}>
                  <Txt variant="label" tone="muted">{label}</Txt>
                  <Money amount={toLyd(n)} lang={lang} variant="bodyStrong" />
                </View>
              ))}
            </Row>
            <Txt variant="small" tone="muted">{L('حصتك من التوصيل ومن رسوم الإلغاء والإرجاع والانتظار.', 'Your share of deliveries and of cancellation, return and waiting fees.')}</Txt>
          </Card>

          <Card>
            <Txt variant="bodyStrong">{L('كل الحركات', 'Every entry')}</Txt>
            <Txt variant="small" tone="muted">{L('الموجب لصالحك، والسالب نقد جمعته لوصّلي.', 'Positive is in your favour; negative is cash you collected for Wasly.')}</Txt>
            <StatementList lines={d.lines} />
          </Card>
        </>
      )}
    </Screen>
  );
}

/** On the work screen: cash held, and a warning when offers have stopped. */
export function CashStrip({ money, onOpen }: { money: { owed: number; limit: number; dueBy: string | null; blocked: 'limit' | 'late' | null }; onOpen: () => void }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  if (!money.blocked && money.owed <= 0) return null;
  return (
    <Card onPress={onOpen} style={money.blocked ? { backgroundColor: colors.dangerSoft, borderColor: colors.danger } : undefined}>
      <Row>
        <Icon name="cash" color={money.blocked ? colors.danger : colors.brand} />
        <View style={{ flex: 1 }}>
          <Txt variant="bodyStrong">
            {money.blocked
              ? L('لن تصلك عروض حتى تسلّم النقد', "You won't get offers until you hand in the cash")
              : L(`معك ${toLyd(money.owed)} د.ل لوصّلي`, `You hold ${toLyd(money.owed)} LYD for Wasly`)}
          </Txt>
          <Txt variant="small" tone="muted">
            {money.blocked === 'limit'
              ? L(`معك ${toLyd(money.owed)} د.ل، والحد ${toLyd(money.limit)} د.ل.`, `You hold ${toLyd(money.owed)} LYD; the limit is ${toLyd(money.limit)} LYD.`)
              : money.blocked === 'late'
                ? L('انتهت المهلة. اذهب إلى مكتب النقد.', 'Time is up. Go to the cash point.')
                : money.dueBy
                  ? L(`سلّمه قبل ${dayTime(money.dueBy, lang)}`, `Hand it in by ${dayTime(money.dueBy, lang)}`)
                  : ''}
          </Txt>
        </View>
        <Icon name="forward" color={colors.textMuted} />
      </Row>
    </Card>
  );
}
