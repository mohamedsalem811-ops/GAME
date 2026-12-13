import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { errorMessage, toLyd, type SellerMoney } from '@wasly/shared';
import { Button, Card, Icon, Money, Row, Screen, Section, StatusBadge, TopBar, Txt, useTheme } from '../ds';
import { radii, space } from '../ds/tokens';
import { useL } from '../i18n';
import { dayTime, StatementList } from '../money';
import { useLoad, useSellerApi } from './data';

/**
 * The seller's balance once orders are delivered. «اسحب فلوسي» asks the office for it;
 * the office prepares the cash and the seller collects it there. No payout days, no fee.
 */
export function SellerMoneyScreen() {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const api = useSellerApi();
  const m = useLoad(api.money);
  const d = m.data;
  const [busy, setBusy] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(fn: () => Promise<SellerMoney>) {
    setBusy(true);
    setError(null);
    try {
      m.setData(await fn());
      setConfirmCancel(false);
    } catch (e) {
      setError((e as { code?: string }).code ?? 'network');
    } finally {
      setBusy(false);
    }
  }

  const total = d ? d.cash + d.bank : 0;
  const w = d?.withdrawal ?? null;
  const limitHit = d ? d.available > 0 && d.withdrawable < d.available : false;

  return (
    <Screen refreshControl={<RefreshControl refreshing={m.loading} onRefresh={m.reload} tintColor={colors.brand} />}>
      <TopBar title={L('رصيدي', 'My balance')} home="/home" />
      {!d ? (
        m.error ? <Txt tone="danger">{errorMessage(lang, m.error)}</Txt> : <Txt tone="muted">{L('جارٍ التحميل…', 'Loading…')}</Txt>
      ) : (
        <>
          <View style={{ backgroundColor: colors.hero, borderRadius: radii.xl, padding: space.xl, gap: space.sm }}>
            <Txt variant="label" tone="onHeroMuted">{total >= 0 ? L('رصيدك في وصّلي', 'Your balance with Wasly') : L('عليك لوصّلي', 'You owe Wasly')}</Txt>
            <Money amount={toLyd(Math.abs(total))} lang={lang} variant="display" tone="accent" />
            <Txt variant="small" tone="onHeroMuted">
              {L('قيمة كل طلب تدخل رصيدك بعد أن يؤكد السائق التسليم.', 'Each order’s value joins your balance once the driver confirms delivery.')}
            </Txt>
            {!w ? (
              <>
                <Button
                  variant="accent"
                  icon="check"
                  title={d.withdrawable > 0 ? L(`اسحب فلوسي · ${toLyd(d.withdrawable)} د.ل`, `Withdraw my money · ${toLyd(d.withdrawable)} LYD`) : L('اسحب فلوسي', 'Withdraw my money')}
                  onPress={() => act(api.withdraw)}
                  busy={busy}
                  disabled={d.withdrawable <= 0 || d.withdrawable < d.payoutMinimum}
                />
                <Txt variant="small" tone="onHeroMuted">
                  {d.available <= 0
                    ? L('لا يوجد رصيد للسحب الآن.', 'Nothing to withdraw right now.')
                    : d.withdrawable < d.payoutMinimum
                      ? L(`أقل مبلغ للسحب ${toLyd(d.payoutMinimum)} د.ل.`, `The smallest withdrawal is ${toLyd(d.payoutMinimum)} LYD.`)
                      : limitHit
                        ? L(`حد السحب اليومي ${toLyd(d.dailyLimit)} د.ل. الباقي تسحبه غدًا.`, `The daily limit is ${toLyd(d.dailyLimit)} LYD. Withdraw the rest tomorrow.`)
                        : L('بدون رسوم. نجهّز المبلغ ونرسل لك رسالة لتستلمه من المكتب.', 'No fee. We prepare it and text you to collect it at the office.')}
                </Txt>
              </>
            ) : null}
          </View>

          {w ? (
            <Card>
              <Row>
                <StatusBadge tone={w.status === 'ready' ? 'done' : 'waiting'} label={w.status === 'ready' ? L('جاهز للاستلام', 'Ready to collect') : L('قيد التجهيز', 'Being prepared')} />
              </Row>
              <Money amount={toLyd(w.amount)} lang={lang} variant="heading" />
              <Txt tone="muted">
                {w.status === 'ready'
                  ? L('تعال للمكتب واستلم المبلغ نقدًا. يصلك إيصال برسالة نصية.', 'Come to the office and collect it in cash. You get a receipt by text message.')
                  : L(`طلبت السحب ${dayTime(w.requestedAt, lang, true)}. نرسل لك رسالة عندما يكون جاهزًا.`, `You asked ${dayTime(w.requestedAt, lang, true)}. We text you when it is ready.`)}
              </Txt>
              {d.cashPoint.address ? (
                <Row style={{ alignItems: 'flex-start' }}>
                  <Icon name="pin" color={colors.brand} />
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyStrong">{d.cashPoint.address}</Txt>
                    {d.cashPoint.hours ? <Txt tone="muted">{d.cashPoint.hours}</Txt> : null}
                  </View>
                </Row>
              ) : null}
              {confirmCancel ? (
                <View style={{ gap: space.sm }}>
                  <Button variant="danger" title={L('نعم، ألغِ السحب', 'Yes, cancel it')} onPress={() => act(api.cancelWithdraw)} busy={busy} />
                  <Button variant="secondary" title={L('لا', 'No')} onPress={() => setConfirmCancel(false)} />
                </View>
              ) : (
                <Button variant="ghost" title={L('ألغِ طلب السحب', 'Cancel the withdrawal')} onPress={() => setConfirmCancel(true)} />
              )}
            </Card>
          ) : null}
          {w?.status === 'cancelled' && w.note ? <Txt tone="muted">{w.note}</Txt> : null}
          {error ? <Txt tone="danger">{errorMessage(lang, error)}</Txt> : null}

          <Row gap={space.md}>
            <Card style={{ flex: 1 }}>
              <Txt variant="label" tone="muted">{L('من الدفع عند الاستلام', 'From cash on delivery')}</Txt>
              <Money amount={toLyd(d.cash)} lang={lang} variant="heading" />
              <Txt variant="small" tone="muted">{L('جمعها السائق من زبائنك', 'Collected by drivers from your customers')}</Txt>
            </Card>
            <Card style={{ flex: 1 }}>
              <Txt variant="label" tone="muted">{L('من التحويل المصرفي', 'From bank transfers')}</Txt>
              <Money amount={toLyd(d.bank)} lang={lang} variant="heading" />
              <Txt variant="small" tone="muted">{L('حوّلها زبائنك لحساب وصّلي', 'Your customers paid Wasly’s account')}</Txt>
            </Card>
          </Row>
          {d.cash < 0 || d.bank < 0 ? (
            <Txt variant="small" tone="muted">{L('الرسوم التي عليك تُخصم من رصيدك عند السحب.', 'Fees you owe come off your balance when you withdraw.')}</Txt>
          ) : null}

          <Section title={L('كل الحركات', 'Every entry')}>
            <Txt variant="small" tone="muted">{L('الموجب لك، والسالب رسوم عليك أو مبلغ استلمته.', 'Positive is yours; negative is a fee or money you collected.')}</Txt>
            <Card>
              <StatementList lines={d.lines} showChannel />
            </Card>
          </Section>
        </>
      )}
    </Screen>
  );
}
