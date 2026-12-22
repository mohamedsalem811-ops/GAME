import { useEffect, useState } from 'react';
import { RefreshControl, Share, View } from 'react-native';
import { errorMessage, INVITE_KINDS, INVITE_STATUS_LABEL, inviteMessage, type InviteStatus, type MyInvites, toLyd } from '@wasly/shared';
import { Button, Card, Field, Icon, Row, Screen, Section, StatusBadge, StatusTone, TopBar, Txt, useTheme } from './ds';
import { radii, space } from './ds/tokens';
import { useAuth } from './auth';
import { useL } from './i18n';
import { dayTime } from './money';
import { useLoad } from './seller/data';

const TONE: Record<InviteStatus, StatusTone> = { open: 'waiting', held: 'info', done: 'done', cancelled: 'problem', expired: 'problem' };

export function useMyInvites() {
  const { request } = useAuth();
  return useLoad(() => request<MyInvites>('/invites/me'));
}

/** Arabic counts: 3 to 10 take the plural, the rest the singular. */
const trips = (n: number) => `${n} ${n >= 3 && n <= 10 ? 'توصيلات' : 'توصيلة'}`;
const days = (n: number) => `${n} ${n >= 3 && n <= 10 ? 'أيام' : 'يومًا'}`;

/** Invite a shop or a driver: the code, the link, and how each friend is doing. */
export function InviteScreen() {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const { user } = useAuth();
  const me = useMyInvites();
  const d = me.data;
  const rewards = d ? INVITE_KINDS.flatMap((k) => (d.rewards[k] ? [{ kind: k, ...d.rewards[k]! }] : [])) : [];
  const driver = user?.role === 'driver';
  const lyd = (n: number) => L(`${toLyd(n)} د.ل`, `LYD ${toLyd(n)}`);

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={me.loading && !!d} onRefresh={me.reload} tintColor={colors.brand} />}
      footer={
        d?.on && d.code && d.url ? (
          <Button variant="accent" large icon="share" title={L('أرسل الدعوة', 'Send the invite')} onPress={() => Share.share({ message: inviteMessage(lang, d.url!, d.code!, d.rewards) }).catch(() => undefined)} />
        ) : undefined
      }
    >
      <TopBar title={L('ادعُ متجرًا أو سائقًا', 'Invite a shop or a driver')} home="/home" />
      {!d ? (
        me.error ? <Txt tone="danger">{errorMessage(lang, me.error)}</Txt> : <Txt tone="muted">{L('جارٍ التحميل…', 'Loading…')}</Txt>
      ) : (
        <>
          <EnterCode data={d} onDone={me.setData} />
          {d.on && d.code ? (
            <View style={{ backgroundColor: colors.hero, borderRadius: radii.xl, padding: space.xl, gap: space.sm, alignItems: 'center' }}>
              <Txt variant="label" tone="onHeroMuted">{L('رمزك', 'Your code')}</Txt>
              <Txt variant="display" tone="accent" selectable style={{ writingDirection: 'ltr', letterSpacing: 4 }}>{d.code}</Txt>
              <Txt tone="onHeroMuted" style={{ textAlign: 'center' }}>{L('أرسل الرابط، أو قل الرمز لصاحبك.', 'Send the link, or tell your friend the code.')}</Txt>
            </View>
          ) : (
            <Txt tone="muted">{L('الدعوات متوقفة الآن.', 'Invites are off for now.')}</Txt>
          )}

          {d.on && rewards.length ? (
            <Section title={L('المكافأة', 'The reward')}>
              {rewards.map((r) => (
                <Card key={r.kind}>
                  <Row>
                    <Icon name={r.kind === 'seller' ? 'store' : 'scooter'} color={colors.brand} />
                    <Txt variant="bodyStrong" style={{ flex: 1 }}>{r.kind === 'seller' ? L('متجر جديد', 'A new shop') : L('سائق جديد', 'A new driver')}</Txt>
                  </Row>
                  <Txt>
                    {L(
                      `لك ${lyd(r.inviter)} ولصاحبك ${lyd(r.invitee)}، بعد ${trips(r.deliveries)} خلال ${days(r.days)}.`,
                      `${lyd(r.inviter)} for you and ${lyd(r.invitee)} for them, after ${r.deliveries} deliveries within ${r.days} days.`,
                    )}
                  </Txt>
                </Card>
              ))}
              <Txt variant="small" tone="muted">
                {L('شروط المكافأة: ', 'Reward terms: ')}
                {driver
                  ? L('مكافأة السائق تُخصم من النقد الذي عليه لوصّلي.', 'A driver’s reward comes off the cash they owe Wasly.')
                  : L('مكافأة المتجر رصيد توصيل: يدفع رسوم التوصيل ولا يُسحب نقدًا.', 'A shop’s reward is delivery credit: it pays delivery fees and can’t be withdrawn.')}{' '}
                {L(
                  'تُحسب الطلبات المسلّمة الحقيقية فقط. رمز واحد لكل حساب جديد. قد نراجع الدعوة قبل دفعها أو نلغيها إذا كانت غير حقيقية. يمكن لوصّلي تغيير المكافأة أو إيقافها لمن ينضم بعد ذلك.',
                  'Only real delivered orders count. One code per new account. We may check an invite before paying, or cancel it if it isn’t genuine. Wasly can change or stop the reward for people who join later.',
                )}
              </Txt>
            </Section>
          ) : null}

          {d.credit > 0 ? (
            <Card>
              <Txt variant="label" tone="muted">{L('رصيد التوصيل عندك', 'Your delivery credit')}</Txt>
              <Txt variant="heading">{lyd(d.credit)}</Txt>
            </Card>
          ) : null}

          {d.on ? (
            <Section title={L('من دعوتهم', 'People you invited')} count={d.list.length}>
              {!d.list.length ? <Txt tone="muted">{L('لم ينضم أحد برمزك بعد.', 'No one has joined with your code yet.')}</Txt> : null}
              {d.list.map((i) => (
                <Card key={i.id}>
                  <Row style={{ justifyContent: 'space-between' }}>
                    <Txt variant="bodyStrong" style={{ flex: 1 }}>{i.name ?? (i.kind === 'seller' ? L('متجر جديد', 'A new shop') : L('سائق جديد', 'A new driver'))}</Txt>
                    <StatusBadge tone={TONE[i.status]} label={L(...INVITE_STATUS_LABEL[i.status])} />
                  </Row>
                  <Txt tone="muted">
                    {L(`${Math.min(i.done, i.needed)} من ${trips(i.needed)}`, `${Math.min(i.done, i.needed)} of ${i.needed} deliveries`)}
                    {i.status === 'open' && i.endsAt ? L(` · حتى ${dayTime(i.endsAt, lang)}`, ` · until ${dayTime(i.endsAt, lang)}`) : ''}
                  </Txt>
                  {i.overLimit ? (
                    <Txt variant="small" tone="muted">{L('وصلت إلى حد المكافآت هذا الشهر، فلم تُدفع مكافأة لك عن هذه الدعوة.', 'You reached this month’s reward limit, so this invite paid you nothing.')}</Txt>
                  ) : i.reward > 0 && i.status !== 'cancelled' && i.status !== 'expired' ? (
                    <Txt variant="small" tone={i.status === 'done' ? 'brand' : 'muted'}>{i.status === 'done' ? L(`وصلتك ${lyd(i.reward)}`, `You got ${lyd(i.reward)}`) : L(`مكافأتك ${lyd(i.reward)}`, `Your reward: ${lyd(i.reward)}`)}</Txt>
                  ) : null}
                </Card>
              ))}
            </Section>
          ) : null}
        </>
      )}
    </Screen>
  );
}

/** For a new account: the code of the person who invited them; afterwards, how far along they are. */
function EnterCode({ data, onDone, folded = false }: { data: MyInvites; onDone: (d: MyInvites) => void; /** One line until it is tapped, for a home screen. */ folded?: boolean }) {
  const { L, lang } = useL();
  const { request } = useAuth();
  const { canEnter, suggested, joined } = data.mine;
  const { colors } = useTheme();
  const [open, setOpen] = useState(!folded || !!suggested);
  const [code, setCode] = useState(suggested ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (suggested) setCode((c) => c || suggested);
  }, [suggested]);

  async function send() {
    setBusy(true);
    setError(null);
    try {
      onDone(await request<MyInvites>('/invites/code', { method: 'POST', body: JSON.stringify({ code }) }));
    } catch (e) {
      const c = (e as { code?: string }).code ?? 'network';
      setError(c === 'invalid_input' ? 'invite_not_found' : c);
    } finally {
      setBusy(false);
    }
  }

  if (joined && (joined.status === 'open' || joined.status === 'held')) {
    return (
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt variant="bodyStrong" style={{ flex: 1 }}>{joined.from ? L(`دعاك ${joined.from}`, `Invited by ${joined.from}`) : L('انضممت بدعوة', 'You joined with an invite')}</Txt>
          <StatusBadge tone={TONE[joined.status]} label={L(...INVITE_STATUS_LABEL[joined.status])} />
        </Row>
        {joined.reward > 0 ? (
          <Txt tone="muted">
            {L(
              `${joined.done} من ${trips(joined.needed)}، ثم تصلك ${toLyd(joined.reward)} د.ل.`,
              `${joined.done} of ${joined.needed} deliveries, then you get LYD ${toLyd(joined.reward)}.`,
            )}
          </Txt>
        ) : null}
      </Card>
    );
  }
  if (!canEnter) return null;
  if (!open) {
    return (
      <Card onPress={() => setOpen(true)} label={L('عندي رمز دعوة', 'I have an invite code')}>
        <Row>
          <Txt variant="bodyStrong" style={{ flex: 1 }}>{L('عندي رمز دعوة', 'I have an invite code')}</Txt>
          <Icon name="plus" color={colors.brand} />
        </Row>
      </Card>
    );
  }
  return (
    <Card>
      <Txt variant="bodyStrong">{L('هل دعاك أحد؟', 'Did someone invite you?')}</Txt>
      <Field
        label={L('رمز الدعوة (6 أحرف)', 'Invite code (6 characters)')}
        value={code}
        onChangeText={(v) => (setCode(v.toUpperCase()), setError(null))}
        autoCapitalize="characters"
        autoCorrect={false}
        maxLength={8}
        ltr
      />
      {error ? <Txt tone="danger" accessibilityLiveRegion="polite">{errorMessage(lang, error)}</Txt> : null}
      <Button variant="secondary" icon="check" title={L('أدخل الرمز', 'Enter the code')} onPress={send} busy={busy} disabled={code.replace(/[\s-]/g, '').length !== 6} />
    </Card>
  );
}

/** On the home screen of a new account only; silent while invites are off or once a code is in. */
export function InviteCodeCard() {
  const me = useMyInvites();
  if (!me.data?.mine.canEnter) return null;
  return <EnterCode data={me.data} onDone={me.setData} folded />;
}
