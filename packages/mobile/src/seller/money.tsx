import { useState } from 'react';
import { Linking, RefreshControl, View } from 'react-native';
import { router } from 'expo-router';
import { errorMessage, toLyd, type AutoPayout, type LedgerKind, type PayoutChannel, type SellerDocLink, type SellerMoney, type StatementLine, type WithdrawalView } from '@wasly/shared';
import { Button, Card, Chip, Divider, Field, Icon, Money, Row, Screen, Section, StatusBadge, Toggle, TopBar, Txt, useTheme, type StatusTone } from '../ds';
import { radii, space } from '../ds/tokens';
import { useL } from '../i18n';
import { dayTime, StatementList } from '../money';
import { deviceMark, readDeviceSecret } from '../biometric';
import { TRACK_URL, useLoad, useSellerApi } from './data';

/** Opens the shop's statement or a receipt in the browser, to print as PDF or download as Excel. */
function useOpenDoc() {
  const api = useSellerApi();
  const { lang } = useL();
  return async (body: SellerDocLink) => {
    const { token } = await api.docLink(body);
    await Linking.openURL(`${TRACK_URL}/r/${token}${lang === 'en' ? '?lang=en' : ''}`);
  };
}

/** A Tripoli date as YYYY-MM-DD. */
const tripoliDate = (at: Date) => new Date(at.getTime() + 2 * 3600_000).toISOString().slice(0, 10);

/** A fresh id per withdraw form, so a double tap or a retry asks only once. */
const newRequestId = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });

/** Typed LYD ("150", "150.5", "١٥٠") → dirhams, or null. */
function typedDirhams(text: string): number | null {
  const s = text.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x660)).replace(/[٫,]/g, '.').trim();
  if (!/^\d+(\.\d{1,3})?$/.test(s)) return null;
  const n = Math.round(Number(s) * 1000);
  return n > 0 ? n : null;
}

const ORDER_KINDS: LedgerKind[] = ['delivery', 'transfer_received', 'transfer_refund', 'claim'];
const WITHDRAW_KINDS: LedgerKind[] = ['payout', 'payout_requested', 'payout_sent', 'payout_returned'];
const FEE_KINDS: LedgerKind[] = ['cancellation_fee', 'return_fee', 'waiting_fee', 'try_fee', 'payout_fee'];
type Filter = 'all' | 'orders' | 'withdrawals' | 'fees';

const DAYS: [string, string][] = [
  ['الأحد', 'Sunday'],
  ['الإثنين', 'Monday'],
  ['الثلاثاء', 'Tuesday'],
  ['الأربعاء', 'Wednesday'],
  ['الخميس', 'Thursday'],
  ['الجمعة', 'Friday'],
  ['السبت', 'Saturday'],
];

/**
 * The seller's balance once orders are delivered. «اسحب فلوسي» asks for it: in cash at the office,
 * or (while bank payouts are on for the shop) to its own bank account.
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
  const [sheet, setSheet] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');

  async function act(fn: () => Promise<SellerMoney>) {
    setBusy(true);
    setError(null);
    try {
      m.setData(await fn());
      setConfirmCancel(false);
      setSheet(false);
    } catch (e) {
      setError((e as { code?: string }).code ?? 'network');
    } finally {
      setBusy(false);
    }
  }

  const total = d ? d.cash + d.bank : 0;
  const w = d?.withdrawal ?? null;
  const limitHit = d ? d.available > 0 && d.withdrawable < d.available : false;
  const bp = d?.bankPayout;
  const lines = (d?.lines ?? []).filter((l: StatementLine) =>
    filter === 'all' ? true : filter === 'orders' ? ORDER_KINDS.includes(l.kind) : filter === 'withdrawals' ? WITHDRAW_KINDS.includes(l.kind) : FEE_KINDS.includes(l.kind),
  );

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
            {d.split ? (
              <Txt variant="small" tone="onHeroMuted">
                {L(`متاح للسحب الآن ${toLyd(d.split.available)} د.ل`, `Free to withdraw now: ${toLyd(d.split.available)} LYD`)}
              </Txt>
            ) : (
              <Txt variant="small" tone="onHeroMuted">
                {L('قيمة كل طلب تدخل رصيدك بعد أن يؤكد السائق التسليم.', 'Each order’s value joins your balance once the driver confirms delivery.')}
              </Txt>
            )}
            {bp && !sheet ? (
              <Button variant="accent" icon="wallet" title={L('اسحب فلوسي', 'Withdraw my money')} onPress={() => setSheet(true)} disabled={d.withdrawable <= 0 && bp.available <= 0} />
            ) : !bp && !w ? (
              <>
                <Button
                  variant="accent"
                  icon="check"
                  title={d.withdrawable > 0 ? L(`اسحب فلوسي · ${toLyd(d.withdrawable)} د.ل`, `Withdraw my money · ${toLyd(d.withdrawable)} LYD`) : L('اسحب فلوسي', 'Withdraw my money')}
                  onPress={() => act(() => api.withdraw({ requestId: newRequestId() }))}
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

          {d.split ? <SplitCard split={d.split} /> : null}

          {d.deliveryCredit ? (
            <Card>
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt variant="bodyStrong">{L('رصيد التوصيل', 'Delivery credit')}</Txt>
                <Money amount={toLyd(d.deliveryCredit)} lang={lang} variant="bodyStrong" />
              </Row>
              <Txt variant="small" tone="muted">
                {L('من الدعوات. يدفع رسوم توصيلك القادمة وحده، ولا يُسحب نقدًا.', 'From invites. It pays your next delivery fees by itself and can’t be withdrawn.')}
              </Txt>
            </Card>
          ) : null}

          {bp && sheet ? <WithdrawSheet money={d} busy={busy} onCancel={() => setSheet(false)} onSend={(body) => act(() => api.withdraw(body))} /> : null}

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

          {bp && bp.payouts.length > 0 ? (
            <Section title={L('تحويلاتك إلى البنك', 'Your bank payouts')}>
              {bp.payouts.slice(0, 5).map((p) => (
                <PayoutTimeline key={p.id} p={p} />
              ))}
            </Section>
          ) : null}

          {bp ? (
            <Card onPress={() => router.push('/bank' as never)}>
              <Row>
                <Icon name="wallet" color={colors.brand} />
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyStrong">{L('حسابي البنكي', 'My bank account')}</Txt>
                  <Txt variant="small" tone="muted">
                    {bp.account ? `${bp.account.bankName ?? bp.account.holderName} · •••• ${bp.account.iban.slice(-4)}` : L('أضف حسابك لتصلك فلوسك بتحويل.', 'Add your account to get paid by transfer.')}
                  </Txt>
                </View>
                <Icon name="forward" color={colors.textMuted} />
              </Row>
            </Card>
          ) : null}

          {bp?.auto ? <AutoPayoutCard auto={bp.auto} hasAccount={!!bp.account?.usable} /> : null}

          {!d.split ? (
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
          ) : null}
          {d.cash < 0 || d.bank < 0 ? (
            <Txt variant="small" tone="muted">{L('الرسوم التي عليك تُخصم من رصيدك عند السحب.', 'Fees you owe come off your balance when you withdraw.')}</Txt>
          ) : null}

          <Section title={L('كل الحركات', 'Every entry')}>
            <Row style={{ flexWrap: 'wrap' }}>
              {(
                [
                  ['all', 'الكل', 'All'],
                  ['orders', 'الطلبات', 'Orders'],
                  ['withdrawals', 'السحب', 'Withdrawals'],
                  ['fees', 'الرسوم', 'Fees'],
                ] as [Filter, string, string][]
              ).map(([k, ar, en]) => (
                <Chip key={k} label={L(ar, en)} selected={filter === k} onPress={() => setFilter(k)} />
              ))}
            </Row>
            <Txt variant="small" tone="muted">{L('الموجب لك، والسالب رسوم عليك أو مبلغ استلمته.', 'Positive is yours; negative is a fee or money you collected.')}</Txt>
            <Card>
              <StatementList lines={lines} showChannel />
            </Card>
            <StatementDownload />
          </Section>
        </>
      )}
    </Screen>
  );
}

/** The balance in its parts: what can be withdrawn now, and why the rest waits. */
function SplitCard({ split }: { split: NonNullable<SellerMoney['split']> }) {
  const { L, lang } = useL();
  const parts: [string, string, number][] = [
    [L('متاح للسحب', 'Free to withdraw'), L('يمكنك سحبه الآن', 'You can take it now'), split.available],
    [L('مع السائقين', 'With drivers'), L('نقد جمعوه ولم يسلّموه للمكتب بعد', 'Cash they collected and haven’t handed in yet'), split.withDriver],
    [L('فترة المراجعة', 'Being checked'), L('طلبات سُلّمت حديثًا، تُتاح بعد مهلة الشكاوى', 'Recent deliveries, free after the claims window'), split.clearing],
    [L('محجوز', 'Held'), L('موقوف لشكوى أو مراجعة', 'Held for a claim or review'), split.held],
    [L('في الطريق لبنكك', 'On its way to your bank'), L('طلبته ولم يصل بعد', 'Asked for and not arrived yet'), split.onTheWay],
  ];
  return (
    <Card>
      {parts
        .filter(([, , n], i) => i === 0 || n > 0)
        .map(([title, hint, n], i) => (
          <View key={title}>
            {i > 0 ? <Divider /> : null}
            <Row style={{ paddingVertical: space.sm }}>
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">{title}</Txt>
                <Txt variant="small" tone="muted">{hint}</Txt>
              </View>
              <Money amount={toLyd(n)} lang={lang} variant="body" />
            </Row>
          </View>
        ))}
      {split.owed > 0 ? (
        <Txt variant="small" tone="danger">{L(`عليك لوصّلي ${toLyd(split.owed)} د.ل من الرسوم، تُخصم من طلباتك القادمة.`, `You owe Wasly ${toLyd(split.owed)} LYD in fees; it comes off your next orders.`)}</Txt>
      ) : null}
    </Card>
  );
}

/** Cash at the office or to the bank, all of it or part, with the fee and when it arrives. */
function WithdrawSheet({
  money,
  busy,
  onCancel,
  onSend,
}: {
  money: SellerMoney;
  busy: boolean;
  onCancel: () => void;
  onSend: (body: { channel: PayoutChannel; amount?: number; requestId: string }) => void;
}) {
  const { L } = useL();
  const bp = money.bankPayout!;
  const usable = !!bp.account?.usable;
  const [channel, setChannel] = useState<PayoutChannel>(usable && !money.withdrawal ? 'bank' : 'cash');
  const [all, setAll] = useState(true);
  const [typed, setTyped] = useState('');
  const [requestId] = useState(newRequestId);
  const [problem, setProblem] = useState<string | null>(null);

  const most = channel === 'bank' ? bp.available : money.withdrawable;
  const amount = all ? most : typedDirhams(typed);
  const tooSmall = amount !== null && amount < money.payoutMinimum;
  const cashBusy = channel === 'cash' && !!money.withdrawal;
  const can = !!amount && amount <= most && !tooSmall && !cashBusy && (channel === 'cash' || usable);

  async function send() {
    setProblem(null);
    // A second check on this phone: its fingerprint or face, when set up for sign-in.
    if (await deviceMark()) {
      const ok = await readDeviceSecret(L('أكّد السحب', 'Confirm the withdrawal'));
      if (!ok) return setProblem(L('لم يتم التأكيد.', 'Not confirmed.'));
    }
    onSend({ channel, amount: all ? undefined : amount!, requestId });
  }

  return (
    <Card>
      <Txt variant="heading">{L('اسحب فلوسي', 'Withdraw my money')}</Txt>
      <Row>
        <Chip label={L('تحويل لبنكي', 'To my bank')} selected={channel === 'bank'} onPress={() => setChannel('bank')} />
        <Chip label={L('نقدًا من المكتب', 'Cash at the office')} selected={channel === 'cash'} onPress={() => setChannel('cash')} />
      </Row>
      {channel === 'bank' && !usable ? (
        <>
          <Txt tone="muted">
            {bp.account
              ? L('حسابك البنكي ما زال قيد التحقق أو في فترة الانتظار بعد التغيير.', 'Your bank account is still being checked or in its waiting time after a change.')
              : L('أضف حسابك البنكي أولًا.', 'Add your bank account first.')}
          </Txt>
          <Button variant="secondary" icon="wallet" title={L('حسابي البنكي', 'My bank account')} onPress={() => router.push('/bank' as never)} />
        </>
      ) : null}
      <Row>
        <Chip label={L(`الكل · ${toLyd(most)} د.ل`, `All · ${toLyd(most)} LYD`)} selected={all} onPress={() => setAll(true)} />
        <Chip label={L('جزء', 'Part')} selected={!all} onPress={() => setAll(false)} />
      </Row>
      {!all ? <Field label={L('المبلغ بالدينار', 'Amount in LYD')} value={typed} onChangeText={setTyped} keyboardType="decimal-pad" ltr /> : null}
      {channel === 'bank' ? (
        <View style={{ gap: space.xs }}>
          <Txt variant="small" tone="muted">
            {bp.fee > 0
              ? L(`رسوم التحويل ${toLyd(bp.fee)} د.ل (تحويل مجاني واحد كل أسبوع).`, `Transfer fee ${toLyd(bp.fee)} LYD (one free transfer a week).`)
              : L(`بدون رسوم · بقي ${bp.freeLeft} تحويل مجاني هذا الأسبوع.`, `No fee · ${bp.freeLeft} free transfer(s) left this week.`)}
          </Txt>
          <Txt variant="small" tone="muted">
            {L('نرسل التحويلات للمصرف مرة كل يوم عمل. يصل عادة خلال يوم إلى يومي عمل.', 'We send transfers to the bank once each working day. It usually arrives within 1–2 working days.')}
          </Txt>
          {bp.account ? <Txt variant="small" tone="muted">{L('إلى', 'To')} {bp.account.holderName} · •••• {bp.account.iban.slice(-4)}</Txt> : null}
        </View>
      ) : (
        <Txt variant="small" tone="muted">
          {cashBusy ? L('عندك طلب سحب نقدي مفتوح.', 'You already have a cash withdrawal open.') : L('بدون رسوم. نرسل لك رسالة عندما يكون جاهزًا في المكتب.', 'No fee. We text you when it is ready at the office.')}
        </Txt>
      )}
      {amount !== null && amount > most ? <Txt tone="danger">{L(`أكثر من المتاح (${toLyd(most)} د.ل).`, `More than is free (${toLyd(most)} LYD).`)}</Txt> : null}
      {tooSmall ? <Txt tone="danger">{L(`أقل مبلغ للسحب ${toLyd(money.payoutMinimum)} د.ل.`, `The smallest withdrawal is ${toLyd(money.payoutMinimum)} LYD.`)}</Txt> : null}
      {problem ? <Txt tone="danger">{problem}</Txt> : null}
      <Button variant="accent" icon="check" title={amount ? L(`اسحب ${toLyd(amount)} د.ل`, `Withdraw ${toLyd(amount)} LYD`) : L('اسحب', 'Withdraw')} onPress={send} busy={busy} disabled={!can} />
      <Button variant="ghost" title={L('إلغاء', 'Cancel')} onPress={onCancel} />
    </Card>
  );
}

/** Asked → approved → sent → arrived, or why it stopped. */
function PayoutTimeline({ p }: { p: WithdrawalView }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const open = useOpenDoc();
  const stopped = p.status === 'rejected' || p.status === 'returned' || p.status === 'cancelled';
  const steps: [string, string | null | undefined, boolean][] = [
    [L('طلبته', 'Asked'), p.requestedAt, true],
    [L('وافقنا', 'Approved'), p.approvedAt, ['approved', 'in_batch', 'sent', 'paid'].includes(p.status)],
    [L('أُرسل للمصرف', 'Sent to the bank'), p.sentAt, ['sent', 'paid'].includes(p.status)],
    [L('وصل حسابك', 'In your account'), p.paidAt, p.status === 'paid'],
  ];
  const tone: StatusTone = p.status === 'paid' ? 'done' : stopped ? 'problem' : 'moving';
  const label =
    p.status === 'paid'
      ? L('وصل', 'Arrived')
      : p.status === 'rejected'
        ? L('أوقفناه', 'Stopped')
        : p.status === 'returned'
          ? L('رجع من المصرف', 'Came back from the bank')
          : p.status === 'cancelled'
            ? L('أُلغي', 'Cancelled')
            : L('في الطريق', 'On the way');
  return (
    <Card>
      <Row>
        <View style={{ flex: 1 }}>
          <Money amount={toLyd(p.amount)} lang={lang} variant="heading" />
          {p.fee ? <Txt variant="small" tone="muted">{L(`رسوم ${toLyd(p.fee)} د.ل`, `Fee ${toLyd(p.fee)} LYD`)}</Txt> : null}
        </View>
        <StatusBadge tone={tone} label={label} />
      </Row>
      {!stopped ? (
        <View style={{ gap: space.xs }}>
          {steps.map(([name, at, done]) => (
            <Row key={name}>
              <Icon name={done ? 'check' : 'clock'} color={done ? colors.success : colors.textMuted} size={18} />
              <Txt tone={done ? undefined : 'muted'} style={{ flex: 1 }}>{name}</Txt>
              {done && at ? <Txt variant="small" tone="muted">{dayTime(at, lang, true)}</Txt> : null}
            </Row>
          ))}
        </View>
      ) : (
        <Txt tone="muted">
          {p.note ?? L('رجع المبلغ إلى رصيدك.', 'The money is back in your balance.')}
          {p.status === 'returned' ? ` ${L('راجع بيانات حسابك البنكي.', 'Check your bank account details.')}` : ''}
        </Txt>
      )}
      {p.status === 'paid' || p.status === 'sent' ? (
        <Button variant="ghost" icon="share" title={L('الإيصال', 'Receipt')} onPress={() => open({ kind: 'receipt', id: p.id }).catch(() => undefined)} />
      ) : null}
    </Card>
  );
}

/** Every week on the chosen day, everything free above what the shop keeps goes to its bank. */
function AutoPayoutCard({ auto, hasAccount }: { auto: AutoPayout; hasAccount: boolean }) {
  const { L, lang } = useL();
  const api = useSellerApi();
  const [v, setV] = useState(auto);
  const [keep, setKeep] = useState(auto.keep ? String(toLyd(auto.keep)) : '');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  async function save() {
    const k = keep.trim() ? typedDirhams(keep) : 0;
    if (k === null) return setMsg({ ok: false, text: L('اكتب مبلغًا صحيحًا.', 'Type a valid amount.') });
    setBusy(true);
    setMsg(null);
    try {
      setV(await api.setAutoPayout({ ...v, keep: k }));
      setMsg({ ok: true, text: L('حُفظ.', 'Saved.') });
    } catch (e) {
      setMsg({ ok: false, text: errorMessage(lang, (e as { code?: string }).code ?? 'network') });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Section title={L('تحويل أسبوعي تلقائي', 'Weekly automatic payout')}>
      <Card>
        <Toggle
          label={L('أرسل رصيدي لبنكي كل أسبوع', 'Send my balance to my bank every week')}
          detail={hasAccount ? undefined : L('يعمل بعد التحقق من حسابك البنكي.', 'Works once your bank account is verified.')}
          value={v.on}
          onChange={(on) => setV({ ...v, on })}
        />
        {v.on ? (
          <>
            <Txt variant="label">{L('اليوم', 'Day')}</Txt>
            <Row style={{ flexWrap: 'wrap' }}>
              {DAYS.map(([ar, en], i) => (
                <Chip key={en} label={L(ar, en)} selected={v.day === i} onPress={() => setV({ ...v, day: i })} />
              ))}
            </Row>
            <Field label={L('اترك في رصيدي (د.ل)', 'Keep in my balance (LYD)')} value={keep} onChangeText={setKeep} keyboardType="decimal-pad" placeholder="0" ltr />
          </>
        ) : null}
        {msg ? <Txt tone={msg.ok ? 'success' : 'danger'}>{msg.text}</Txt> : null}
        <Button variant="secondary" title={L('احفظ', 'Save')} onPress={save} busy={busy} />
      </Card>
    </Section>
  );
}

/** The statement for a period, opened in the browser: print to PDF or download Excel. */
function StatementDownload() {
  const { L, lang } = useL();
  const open = useOpenDoc();
  const [range, setRange] = useState<'30' | 'month' | 'last'>('30');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function period(): { from?: string; to?: string } {
    const now = new Date();
    const today = tripoliDate(now);
    if (range === '30') return {};
    const first = `${today.slice(0, 8)}01`;
    if (range === 'month') return { from: first, to: today };
    const lastEnd = tripoliDate(new Date(Date.parse(`${first}T12:00:00Z`) - 86400_000));
    return { from: `${lastEnd.slice(0, 8)}01`, to: lastEnd };
  }

  async function go() {
    setBusy(true);
    setError(null);
    try {
      await open({ kind: 'statement', ...period() });
    } catch (e) {
      setError((e as { code?: string }).code ?? 'network');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <Txt variant="bodyStrong">{L('كشف حساب للطباعة أو Excel', 'Statement to print or for Excel')}</Txt>
      <Row style={{ flexWrap: 'wrap' }}>
        <Chip label={L('آخر 30 يومًا', 'Last 30 days')} selected={range === '30'} onPress={() => setRange('30')} />
        <Chip label={L('هذا الشهر', 'This month')} selected={range === 'month'} onPress={() => setRange('month')} />
        <Chip label={L('الشهر الماضي', 'Last month')} selected={range === 'last'} onPress={() => setRange('last')} />
      </Row>
      {error ? <Txt tone="danger">{errorMessage(lang, error)}</Txt> : null}
      <Button variant="secondary" icon="share" title={L('افتح الكشف', 'Open the statement')} onPress={go} busy={busy} />
    </Card>
  );
}
