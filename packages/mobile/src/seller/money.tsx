import { useEffect, useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { errorMessage, toLyd, WEEKDAYS } from '@wasly/shared';
import { Button, Card, Field, Icon, Money, Row, Screen, Section, StatusBadge, TopBar, Txt, useTheme } from '../ds';
import { radii, space } from '../ds/tokens';
import { useL } from '../i18n';
import { dayTime, StatementList } from '../money';
import { useLoad, useSellerApi } from './data';

/** What Wasly owes the seller, when it is paid, the bank account for transfers, and every entry. */
export function SellerMoneyScreen() {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const api = useSellerApi();
  const m = useLoad(api.money);
  const d = m.data;
  const [bankName, setBankName] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!d) return;
    setBankName(d.account?.bankName ?? '');
    setAccountName(d.account?.accountName ?? '');
    setAccountNumber(d.account?.accountNumber ?? '');
  }, [d]);

  async function saveAccount() {
    setBusy(true);
    setError(null);
    try {
      m.setData(await api.setPayoutAccount({ bankName: bankName.trim(), accountName: accountName.trim(), accountNumber: accountNumber.trim() }));
      setEditing(false);
    } catch (e) {
      setError((e as { code?: string }).code ?? 'network');
    } finally {
      setBusy(false);
    }
  }

  const total = d ? d.cash + d.bank : 0;
  const days = d ? d.payoutDays.map((n) => L(...WEEKDAYS[n])).join(L(' و', ' and ')) : '';

  return (
    <Screen refreshControl={<RefreshControl refreshing={m.loading} onRefresh={m.reload} tintColor={colors.brand} />}>
      <TopBar title={L('رصيدي', 'My balance')} home="/home" />
      {!d ? (
        m.error ? <Txt tone="danger">{errorMessage(lang, m.error)}</Txt> : <Txt tone="muted">{L('جارٍ التحميل…', 'Loading…')}</Txt>
      ) : (
        <>
          <View style={{ backgroundColor: colors.hero, borderRadius: radii.xl, padding: space.xl, gap: space.sm }}>
            <Txt variant="label" tone="onHeroMuted">{total >= 0 ? L('لك عند وصّلي', 'Wasly owes you') : L('عليك لوصّلي', 'You owe Wasly')}</Txt>
            <Money amount={toLyd(Math.abs(total))} lang={lang} variant="display" tone="accent" />
            <Txt tone="onHero">
              {L(`الدفعة القادمة ${dayTime(d.nextPayout, lang, false)}`, `Next payout ${dayTime(d.nextPayout, lang, false)}`)}
            </Txt>
            <Txt variant="small" tone="onHeroMuted">
              {L(`ندفع أيام ${days}. الأرصدة أقل من ${toLyd(d.payoutMinimum)} د.ل تنتظر الدفعة التالية.`, `We pay on ${days}. Balances under ${toLyd(d.payoutMinimum)} LYD wait for the next payout.`)}
            </Txt>
          </View>

          <Row gap={space.md}>
            <Card style={{ flex: 1 }}>
              <Txt variant="label" tone="muted">{L('نقدًا من المكتب', 'Cash at the office')}</Txt>
              <Money amount={toLyd(d.cash)} lang={lang} variant="heading" />
              <Txt variant="small" tone="muted">{L('من طلبات الدفع عند الاستلام', 'From cash-on-delivery orders')}</Txt>
            </Card>
            <Card style={{ flex: 1 }}>
              <Txt variant="label" tone="muted">{L('تحويل لحسابك', 'Transfer to you')}</Txt>
              <Money amount={toLyd(d.bank)} lang={lang} variant="heading" />
              <Txt variant="small" tone="muted">{L('من طلبات التحويل المصرفي', 'From bank-transfer orders')}</Txt>
            </Card>
          </Row>
          {d.cash < 0 || d.bank < 0 ? (
            <Txt variant="small" tone="muted">{L('الرسوم التي عليك في جانب تُخصم من الجانب الآخر عند الدفع.', 'Fees you owe on one side come off the other when we pay.')}</Txt>
          ) : null}

          <Section title={L('حسابك البنكي', 'Your bank account')}>
            {d.account && !editing ? (
              <Card>
                <Row>
                  <Icon name="check" color={colors.brand} />
                  <View style={{ flex: 1 }}>
                    <Txt variant="bodyStrong">{d.account.bankName}</Txt>
                    <Txt>{d.account.accountName}</Txt>
                    <Txt tone="muted" style={{ writingDirection: 'ltr', textAlign: lang === 'ar' ? 'right' : 'left' }}>{d.account.accountNumber}</Txt>
                  </View>
                </Row>
                <Button variant="ghost" title={L('غيّره', 'Change it')} onPress={() => setEditing(true)} />
              </Card>
            ) : (
              <>
                {!d.account ? (
                  <Row>
                    <StatusBadge tone="waiting" label={L('مطلوب للتحويل', 'Needed for transfers')} />
                  </Row>
                ) : null}
                <Txt variant="small" tone="muted">{L('نحوّل إليه ما دفعه زبائنك بالتحويل المصرفي.', 'We send here what your customers paid by bank transfer.')}</Txt>
                <Field label={L('المصرف', 'Bank')} value={bankName} onChangeText={setBankName} />
                <Field label={L('اسم صاحب الحساب', 'Account holder')} value={accountName} onChangeText={setAccountName} autoComplete="name" />
                <Field label={L('رقم الحساب أو IBAN', 'Account number or IBAN')} value={accountNumber} onChangeText={setAccountNumber} autoCapitalize="characters" ltr />
                {error ? <Txt tone="danger">{errorMessage(lang, error)}</Txt> : null}
                <Button
                  variant="primary"
                  icon="check"
                  title={L('احفظ الحساب', 'Save account')}
                  onPress={saveAccount}
                  busy={busy}
                  disabled={!bankName.trim() || !accountName.trim() || accountNumber.trim().length < 4}
                />
              </>
            )}
          </Section>

          <Section title={L('كل الحركات', 'Every entry')}>
            <Txt variant="small" tone="muted">{L('الموجب لك، والسالب رسوم عليك أو دفعة وصلتك.', 'Positive is yours; negative is a fee or a payout you received.')}</Txt>
            <Card>
              <StatementList lines={d.lines} showChannel />
            </Card>
          </Section>
        </>
      )}
    </Screen>
  );
}
