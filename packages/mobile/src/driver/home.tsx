import type { FeatureFlags } from '@wasly/shared';
import { SignInSettings } from '../screens/sign-in-settings';
import { useState } from 'react';
import { Linking, RefreshControl, View } from 'react-native';
import { router } from 'expo-router';
import { errorMessage, OfficeSettings, VEHICLE_TYPES, VehicleType } from '@wasly/shared';
import { Button, Card, Chip, Field, Icon, IconButton, Logo, Row, Screen, Section, StatusBadge, Txt, useTheme } from '../ds';
import type { IconName } from '../ds';
import { radii, space } from '../ds/tokens';
import { useAuth } from '../auth';
import { useI18n, useL } from '../i18n';
import { useLoad } from '../seller/data';
import { vehicleIcon, vehicleLabel } from '../seller/labels';
import { stopTracking } from './location';
import { WorkPanel } from './work';
import { featuresOf } from '../features';
import { useSupportUnread } from '../support';
import { InviteCodeCard } from '../invites';
import { prefKey, usePref } from '../prefs';
import { AccountPrivacy } from '../account-privacy';

const SHOW_PROTOTYPES = process.env.EXPO_PUBLIC_SHOW_PROTOTYPES === '1';

interface DriverMe {
  status: 'pending' | 'active' | 'suspended';
  name: string | null;
  vehicleType: VehicleType | null;
  plate: string | null;
  joinRequested: boolean;
  suspendedReason: string | null;
  office: OfficeSettings;
  features?: Partial<FeatureFlags>;
  /** Missing on an older server. */
  practice?: { doneAt: string | null; needed: boolean };
}

/** The driver app's home: join, then visit the office, then work. */
export function DriverHomeScreen() {
  const { L, lang } = useL();
  const { colors, dark, setPreference } = useTheme();
  const { setLanguage } = useI18n();
  const { request, logout } = useAuth();
  const me = useLoad(() => request<DriverMe>('/driver/me'));
  const supportUnread = useSupportUnread();
  const [editing, setEditing] = useState(false);
  const [onJob, setOnJob] = useState(false);

  /** Signing out also stops offers and location sharing. */
  async function signOut() {
    await stopTracking();
    await request('/driver/online', { method: 'PUT', body: JSON.stringify({ online: false }) }).catch(() => undefined);
    await logout();
  }

  const d = me.data;
  return (
    <Screen refreshControl={<RefreshControl refreshing={me.loading} onRefresh={me.reload} tintColor={colors.brand} />}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Logo size={40} latin={false} />
        <Row gap={0}>
          <IconButton icon="globe" label={L('English', 'العربية')} onPress={() => setLanguage(lang === 'ar' ? 'en' : 'ar')} />
          <IconButton icon={dark ? 'sun' : 'moon'} label={dark ? L('الوضع الفاتح', 'Light mode') : L('الوضع الداكن', 'Dark mode')} onPress={() => setPreference(dark ? 'light' : 'dark')} />
        </Row>
      </Row>

      {!d ? (
        me.error ? <Txt tone="danger">{errorMessage(lang, me.error)}</Txt> : <Txt tone="muted">{L('جارٍ التحميل…', 'Loading…')}</Txt>
      ) : d.status === 'pending' && (!d.joinRequested || editing) ? (
        <JoinForm initial={d} onDone={(next) => { me.setData(next); setEditing(false); }} />
      ) : d.status === 'pending' ? (
        <>
          <Hero tone="waiting" badge={L('طلبك وصلنا', 'Request received')} title={L(`أهلًا ${d.name}، خطوة أخيرة: زرنا في المكتب`, `Hi ${d.name}, one last step: visit our office`)} />
          <OfficeCard office={d.office} />
          <Card>
            <Txt variant="bodyStrong">{L('أحضر معك', 'Bring with you')}</Txt>
            <Check icon="user" text={L('بطاقتك الشخصية أو جواز السفر', 'Your national ID card or passport')} />
            <Check icon="check" text={L('رخصة القيادة', 'Your driving licence')} />
            <Check icon={vehicleIcon(d.vehicleType ?? 'motorbike')} text={L(`${vehicleLabel(d.vehicleType ?? 'motorbike', L)} التي ستعمل بها، وأوراقها`, `The ${vehicleLabel(d.vehicleType ?? 'motorbike', L).toLowerCase()} you will work with, and its papers`)} />
            <Txt variant="small" tone="muted">
              {L('نصوّرها في المكتب ونوقّع العقد معك، ثم يفتح حسابك للعمل في نفس اليوم.', 'We photograph them at the office and sign the contract with you; your account opens for work the same day.')}
            </Txt>
          </Card>
          <PracticeCard me={d} />
          <InviteCodeCard />
          <Button variant="ghost" icon="undo" title={L('عدّل طلبك', 'Change your request')} onPress={() => setEditing(true)} />
        </>
      ) : d.status === 'suspended' ? (
        <>
          <Hero tone="problem" badge={L('الحساب موقوف', 'Account suspended')} title={L('حسابك موقوف مؤقتًا', 'Your account is suspended for now')} />
          {d.suspendedReason ? (
            <Card>
              <Txt variant="label" tone="muted">{L('السبب', 'Reason')}</Txt>
              <Txt>{d.suspendedReason}</Txt>
            </Card>
          ) : null}
          <OfficeCard office={d.office} title={L('تواصل مع المكتب', 'Contact the office')} />
        </>
      ) : (
        <>
          <WorkPanel demand={featuresOf(d).demandMap} big={featuresOf(d).bigButtons} onJobChange={setOnJob} />
          {onJob ? null : <PracticeCard me={d} />}
          {featuresOf(d).invites && !onJob ? <Button variant="secondary" icon="share" title={L('ادعُ متجرًا أو سائقًا', 'Invite a shop or a driver')} onPress={() => router.push('/invite' as never)} /> : null}
          <Button variant="secondary" icon="cash" title={L('المال والأرباح', 'Money and earnings')} onPress={() => router.push('/money' as never)} />
          {featuresOf(d).driverMilestones ? <Button variant="secondary" icon="image" title={L('بطاقات إنجازاتي', 'My milestone cards')} onPress={() => router.push('/cards' as never)} /> : null}
          <Card>
            <Row>
              <Icon name={vehicleIcon(d.vehicleType ?? 'motorbike')} color={colors.brand} size={28} />
              <View style={{ flex: 1 }}>
                <Txt variant="bodyStrong">{vehicleLabel(d.vehicleType ?? 'motorbike', L)}</Txt>
                {d.plate ? <Txt tone="muted" style={{ writingDirection: 'ltr', textAlign: lang === 'ar' ? 'right' : 'left' }}>{d.plate}</Txt> : null}
              </View>
            </Row>
          </Card>
        </>
      )}

      <Button
        variant={supportUnread ? 'primary' : 'ghost'}
        icon="help"
        title={supportUnread ? L(`المساعدة · ردّ جديد (${supportUnread})`, `Help · new reply (${supportUnread})`) : L('المساعدة', 'Help')}
        onPress={() => router.push('/support' as never)}
      />
      {SHOW_PROTOTYPES ? (
        <Button variant="ghost" title={L('النماذج التجريبية (الخطوة 2)', 'Step 2 prototypes')} onPress={() => router.push('/proto' as never)} />
      ) : null}
      {d ? <AccountPrivacy /> : null}
      <SignInSettings />
      <Button variant="ghost" icon="door" title={L('تسجيل الخروج', 'Log out')} onPress={signOut} />
    </Screen>
  );
}

/** Offered until it is done or closed; it stays under Help afterwards. */
function PracticeCard({ me }: { me: DriverMe }) {
  const { L } = useL();
  const { colors } = useTheme();
  const { user } = useAuth();
  const [closed, setClosed] = usePref(prefKey('practice_closed', user?.id));
  if (!featuresOf(me).practiceDelivery || me.practice?.doneAt || me.practice?.needed || closed === undefined || closed === '1') return null;
  return (
    <Card style={{ backgroundColor: colors.accentSoft, borderColor: colors.accentSoft }}>
      <Row>
        <View style={{ flex: 1 }}>
          <Txt variant="bodyStrong">{L('جرّب توصيلة كاملة', 'Try a whole delivery')}</Txt>
          <Txt variant="small" tone="muted">{L('دقيقتان على هاتفك فقط، بلا طلب حقيقي.', 'Two minutes, on your phone only. Not a real order.')}</Txt>
        </View>
        <IconButton icon="close" tone="muted" label={L('إخفاء', 'Hide')} onPress={() => setClosed('1')} />
      </Row>
      <Button variant="primary" icon="play" title={L('ابدأ التدريب', 'Start practice')} onPress={() => router.push('/practice' as never)} />
    </Card>
  );
}

function Hero({ tone, badge, title }: { tone: 'waiting' | 'done' | 'problem'; badge: string; title: string }) {
  const { colors } = useTheme();
  return (
    <View style={{ backgroundColor: tone === 'problem' ? colors.dangerSoft : colors.hero, borderRadius: radii.xl, padding: space.xl, gap: space.md }}>
      <StatusBadge tone={tone} label={badge} />
      <Txt variant="title" tone={tone === 'problem' ? 'default' : 'onHero'} accessibilityLiveRegion="polite">
        {title}
      </Txt>
    </View>
  );
}

function Check({ icon, text }: { icon: IconName; text: string }) {
  const { colors } = useTheme();
  return (
    <Row>
      <Icon name={icon} color={colors.brand} />
      <Txt style={{ flex: 1 }}>{text}</Txt>
    </Row>
  );
}

function OfficeCard({ office, title }: { office: OfficeSettings; title?: string }) {
  const { L } = useL();
  return (
    <Card>
      <Txt variant="label" tone="muted">{title ?? L('المكتب', 'The office')}</Txt>
      {office.address ? (
        <>
          <Txt variant="bodyStrong">{office.address}</Txt>
          {office.hours ? <Txt tone="muted">{office.hours}</Txt> : null}
          <Row style={{ flexWrap: 'wrap' }}>
            {office.mapUrl ? <Button variant="secondary" icon="navigate" title={L('افتح الخريطة', 'Open the map')} onPress={() => Linking.openURL(office.mapUrl!).catch(() => undefined)} /> : null}
            {office.phone ? <Button variant="ghost" icon="phone" title={L('اتصل', 'Call')} onPress={() => Linking.openURL(`tel:${office.phone}`).catch(() => undefined)} /> : null}
          </Row>
        </>
      ) : (
        <Txt tone="muted">{L('سنتصل بك لنحدد موعدًا في المكتب.', 'We will call you to set a time at the office.')}</Txt>
      )}
    </Card>
  );
}

function JoinForm({ initial, onDone }: { initial: DriverMe; onDone: (me: DriverMe) => void }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const { request } = useAuth();
  const [name, setName] = useState(initial.name ?? '');
  const [vehicle, setVehicle] = useState<VehicleType | null>(initial.vehicleType);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nameOk = name.trim().length >= 2;
  async function send() {
    setTried(true);
    setError(null);
    if (!nameOk || !vehicle) return;
    setBusy(true);
    try {
      onDone(await request<DriverMe>('/driver/join', { method: 'PUT', body: JSON.stringify({ name: name.trim(), vehicleType: vehicle }) }));
    } catch (e) {
      setError((e as { code?: string }).code ?? 'network');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <View style={{ backgroundColor: colors.hero, borderRadius: radii.xl, padding: space.xl, gap: space.sm }}>
        <Txt variant="title" tone="onHero">{L('اعمل مع وصّلي', 'Drive with Wasly')}</Txt>
        <Txt tone="onHeroMuted">{L('أرسل طلبك الآن، ثم زرنا في المكتب مرة واحدة لنسجّلك.', 'Send your request now, then visit our office once to register.')}</Txt>
      </View>
      <Section title={L('من أنت؟', 'About you')}>
        <Field
          label={L('اسمك الكامل', 'Your full name')}
          value={name}
          onChangeText={setName}
          autoComplete="name"
        />
        {tried && !nameOk ? <Txt variant="label" tone="danger">{L('اكتب اسمك كما في البطاقة', 'Write your name as on your ID')}</Txt> : null}
      </Section>
      <Section title={L('بماذا ستوصّل؟', 'What will you drive?')}>
        <Row style={{ flexWrap: 'wrap' }} accessibilityRole="radiogroup">
          {VEHICLE_TYPES.map((v) => (
            <Chip key={v} label={vehicleLabel(v, L)} selected={vehicle === v} onPress={() => setVehicle(v)}>
              <Icon name={vehicleIcon(v)} color={vehicle === v ? colors.brand : colors.textMuted} />
            </Chip>
          ))}
        </Row>
        {tried && !vehicle ? <Txt variant="label" tone="danger">{L('اختر المركبة', 'Pick your vehicle')}</Txt> : null}
      </Section>
      {error ? <Txt tone="danger" accessibilityLiveRegion="polite">{errorMessage(lang, error)}</Txt> : null}
      <Button variant="accent" large icon="forward" title={L('أرسل طلبي', 'Send my request')} onPress={send} busy={busy} />
    </>
  );
}
