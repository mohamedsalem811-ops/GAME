import { useState } from 'react';
import { RefreshControl, View } from 'react-native';
import { checkLibyanIban, errorMessage, formatIban, type BankAccountView } from '@wasly/shared';
import { Button, Card, Field, Icon, Row, Screen, Section, StatusBadge, TopBar, Txt, useTheme, type StatusTone } from '../ds';
import { space } from '../ds/tokens';
import { useL } from '../i18n';
import { dayTime } from '../money';
import { useLoad, useSellerApi } from './data';

const STATUS: Record<BankAccountView['status'], [string, string, StatusTone]> = {
  name_check: ['نتحقق من الاسم', 'Checking the name', 'waiting'],
  on_hold: ['موقوف', 'On hold', 'problem'],
  verified: ['موثّق', 'Verified', 'done'],
  rejected: ['مرفوض', 'Rejected', 'problem'],
};

/** Hours and minutes until `at`, or null once it has passed. */
function timeLeft(at: string, L: (ar: string, en: string) => string): string | null {
  const ms = new Date(at).getTime() - Date.now();
  if (ms <= 0) return null;
  const h = Math.floor(ms / 3600_000);
  const m = Math.ceil((ms % 3600_000) / 60_000);
  return h > 0 ? L(`${h} ساعة و${m} دقيقة`, `${h} h ${m} min`) : L(`${m} دقيقة`, `${m} min`);
}

/**
 * The shop's bank account for payouts. A change needs the password and a code by text, and
 * no payout goes to a new account until its waiting time ends, so a stolen phone can't redirect money.
 */
export function SellerBankScreen() {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const api = useSellerApi();
  const a = useLoad(api.bankAccount);
  const account = a.data?.account ?? null;
  const [editing, setEditing] = useState(false);
  const [iban, setIban] = useState('');
  const [holder, setHolder] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ibanCheck = iban.trim() ? checkLibyanIban(iban) : null;

  async function sendCode() {
    setBusy(true);
    setError(null);
    try {
      await api.bankAccountCode();
      setCodeSent(true);
    } catch (e) {
      setError((e as { code?: string }).code ?? 'network');
    } finally {
      setBusy(false);
    }
  }

  async function save() {
    setBusy(true);
    setError(null);
    try {
      await api.setBankAccount({ iban, holderName: holder, password, code });
      setEditing(false);
      setPassword('');
      setCode('');
      setCodeSent(false);
      await a.reload();
    } catch (e) {
      setError((e as { code?: string }).code ?? 'network');
    } finally {
      setBusy(false);
    }
  }

  const left = account ? timeLeft(account.holdUntil, L) : null;

  return (
    <Screen refreshControl={<RefreshControl refreshing={a.loading} onRefresh={a.reload} tintColor={colors.brand} />}>
      <TopBar title={L('حسابي البنكي', 'My bank account')} home="/money" />
      {a.error && !a.data ? <Txt tone="danger">{errorMessage(lang, a.error)}</Txt> : null}
      {account ? (
        <Card>
          <Row>
            <Icon name="wallet" color={colors.brand} />
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong">{account.holderName}</Txt>
              <Txt variant="small" tone="muted">{account.bankName ?? L(`مصرف رقم ${account.bankCode}`, `Bank ${account.bankCode}`)}</Txt>
            </View>
            <StatusBadge tone={STATUS[account.status][2]} label={L(STATUS[account.status][0], STATUS[account.status][1])} />
          </Row>
          <Txt variant="bodyStrong" style={{ writingDirection: 'ltr', textAlign: 'left' }}>{formatIban(account.iban)}</Txt>
          {account.usable ? (
            <Txt tone="success">{L('تحويلاتك تصل لهذا الحساب.', 'Your payouts go to this account.')}</Txt>
          ) : left ? (
            <Txt tone="muted">
              {L(`للأمان، أول تحويل لهذا الحساب بعد ${left}.`, `For safety, the first payout to this account is in ${left}.`)}
            </Txt>
          ) : account.status === 'name_check' ? (
            <Txt tone="muted">{L('نتأكد أن الاسم يطابق صاحب المتجر. عادة خلال يوم عمل.', 'We check the name matches the shop owner. Usually within a working day.')}</Txt>
          ) : null}
          {account.note ? <Txt tone="muted">{account.note}</Txt> : null}
          <Txt variant="small" tone="muted">{L('أُضيف', 'Added')} {dayTime(account.createdAt, lang, true)}</Txt>
        </Card>
      ) : a.data ? (
        <Txt tone="muted">{L('لم تضف حسابًا بعد. أضفه لتصلك فلوسك بتحويل بدل الاستلام من المكتب.', 'No account yet. Add one to get paid by transfer instead of collecting at the office.')}</Txt>
      ) : null}

      {!editing ? (
        a.data ? <Button variant={account ? 'secondary' : 'accent'} icon="wallet" title={account ? L('غيّر الحساب', 'Change the account') : L('أضف حسابي', 'Add my account')} onPress={() => setEditing(true)} /> : null
      ) : (
        <Section title={account ? L('حساب جديد', 'New account') : L('أضف حسابك', 'Add your account')}>
          <Card>
            <Field
              label="IBAN"
              hint={
                ibanCheck && !ibanCheck.ok
                  ? L('رقم IBAN غير صحيح. يبدأ بـ LY ثم 23 رقمًا.', 'This IBAN isn’t right. It starts with LY and 23 digits.')
                  : L('تجده في تطبيق مصرفك أو على كشف الحساب.', 'Find it in your bank’s app or on your statement.')
              }
              value={iban}
              onChangeText={setIban}
              autoCapitalize="characters"
              autoCorrect={false}
              placeholder="LY83 0020 4800 0020 1001 2036 1"
              ltr
            />
            <Field
              label={L('اسم صاحب الحساب', 'Account holder’s name')}
              hint={L('كما هو في المصرف. يجب أن يكون صاحب المتجر أو الشركة.', 'As the bank has it. It must be the shop owner or the company.')}
              value={holder}
              onChangeText={setHolder}
            />
            <Field label={L('كلمة المرور', 'Password')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="current-password" textContentType="password" ltr />
            {codeSent ? (
              <Field label={L('الرمز الذي وصلك برسالة', 'The code we texted you')} value={code} onChangeText={setCode} keyboardType="number-pad" autoComplete="sms-otp" textContentType="oneTimeCode" ltr />
            ) : null}
            {error ? <Txt tone="danger">{errorMessage(lang, error)}</Txt> : null}
            {!codeSent ? (
              <Button variant="accent" title={L('أرسل لي رمزًا', 'Text me a code')} onPress={sendCode} busy={busy} disabled={!ibanCheck?.ok || holder.trim().length < 3 || !password} />
            ) : (
              <Button variant="accent" icon="check" title={L('احفظ الحساب', 'Save the account')} onPress={save} busy={busy} disabled={!ibanCheck?.ok || holder.trim().length < 3 || !password || code.trim().length < 4} />
            )}
            <Button variant="ghost" title={L('إلغاء', 'Cancel')} onPress={() => setEditing(false)} />
            <Txt variant="small" tone="muted">
              {L(
                'للأمان: بعد أي تغيير نرسل لك رسالة، ولا يصل أي تحويل للحساب الجديد قبل انتهاء مدة الانتظار.',
                'For safety: after any change we text you, and no payout goes to the new account until its waiting time ends.',
              )}
            </Txt>
          </Card>
        </Section>
      )}
      <View style={{ height: space.lg }} />
    </Screen>
  );
}
