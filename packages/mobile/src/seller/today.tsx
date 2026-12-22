import { RefreshControl, View } from 'react-native';
import { router } from 'expo-router';
import { toLyd } from '@wasly/shared';
import { Button, Card, Icon, IconButton, Logo, Money, ParcelIcon, Row, Screen, Section, StatusBadge, TopBar, Txt, useTheme } from '../ds';
import { radii, space } from '../ds/tokens';
import { useAuth } from '../auth';
import { useI18n, useL } from '../i18n';
import { SellerOrder, useLoad, useSellerApi } from './data';
import { statusText, zoneName } from './labels';
import { featuresOf } from '../features';
import { useSupportUnread } from '../support';
import { InviteCodeCard } from '../invites';
import { prefKey, usePref } from '../prefs';

const go = (href: string) => router.push(href as never);
const ACTIVE = ['pending', 'assigned', 'picked_up'];
const SHOW_PROTOTYPES = process.env.EXPO_PUBLIC_SHOW_PROTOTYPES === '1';

const isToday = (iso: string) => new Date(iso).toDateString() === new Date().toDateString();

export function SellerHomeScreen() {
  const { L, lang } = useL();
  const { setLanguage } = useI18n();
  const { colors, dark, setPreference } = useTheme();
  const { logout, user } = useAuth();
  const [guideClosed, setGuideClosed] = usePref(prefKey('guide_closed', user?.id));
  const sellerApi = useSellerApi();
  const profile = useLoad(sellerApi.profile);
  const addresses = useLoad(sellerApi.addresses);
  const orders = useLoad(() => sellerApi.orders('?limit=50'));
  const money = useLoad(sellerApi.money);
  const supportUnread = useSupportUnread();

  const list = orders.data?.orders ?? [];
  const needsYou = list.filter((o) => o.status === 'awaiting_location' || o.status === 'failed');
  const active = list.filter((o) => ACTIVE.includes(o.status));
  const delivered = list.filter((o) => o.status === 'delivered' && isToday(o.createdAt));
  const sum = (os: SellerOrder[]) => os.reduce((s, o) => s + (o.quote?.sellerReceives ?? 0), 0);
  const refreshing = orders.loading && !!orders.data;
  const refresh = () => {
    orders.reload();
    money.reload();
    profile.reload();
    addresses.reload();
  };

  const setupNeeded = profile.data && (!profile.data.complete || (addresses.data && addresses.data.length === 0));

  // Until the first real order, or until the shop closes it. It stays under Help.
  const showGuide = featuresOf(profile.data).shopGuide && !!orders.data && list.length === 0 && guideClosed !== undefined && guideClosed !== '1';

  return (
    <Screen
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} />}
      footer={
        <Button
          variant="accent"
          large
          icon="plus"
          title={L('طلب جديد', 'New order')}
          onPress={() => go(setupNeeded ? '/account' : '/orders/new')}
        />
      }
    >
      <Row style={{ justifyContent: 'space-between' }}>
        <Logo size={40} latin={false} />
        <Row gap={0}>
          <IconButton icon="globe" label={L('English', 'العربية')} onPress={() => setLanguage(lang === 'ar' ? 'en' : 'ar')} />
          <IconButton icon={dark ? 'sun' : 'moon'} label={dark ? L('الوضع الفاتح', 'Light mode') : L('الوضع الداكن', 'Dark mode')} onPress={() => setPreference(dark ? 'light' : 'dark')} />
          <IconButton icon="help" label={L('المساعدة', 'Help')} onPress={() => go('/support')} />
          <IconButton icon="store" label={L('متجري', 'My shop')} onPress={() => go('/account')} />
        </Row>
      </Row>

      {supportUnread ? (
        <Card onPress={() => go('/support')} label={L('ردّ فريق وصّلي على طلبك', 'Wasly replied to your request')} style={{ backgroundColor: colors.infoSoft, borderColor: colors.infoSoft }}>
          <Row>
            <Icon name="chat" color={colors.info} />
            <Txt variant="bodyStrong" style={{ flex: 1 }}>{L('ردّ فريق وصّلي على طلبك', 'Wasly replied to your request')}</Txt>
            <Icon name="forward" color={colors.info} />
          </Row>
        </Card>
      ) : null}

      {setupNeeded ? (
        <Card onPress={() => go('/account')} label={L('أكمل بيانات متجرك', 'Finish setting up your shop')} style={{ backgroundColor: colors.accentSoft, borderColor: colors.accentSoft }}>
          <Row>
            <Icon name="store" color={colors.text} size={28} />
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong">{L('أكمل بيانات متجرك', 'Finish setting up your shop')}</Txt>
              <Txt variant="small" tone="muted">
                {L('اسم المتجر ومكان الاستلام، مرة واحدة فقط، ثم تطلب سائقًا في ثوانٍ.', 'Your shop name and pickup place, once, then you can get a driver in seconds.')}
              </Txt>
            </View>
            <Icon name="forward" color={colors.textMuted} size={20} rtl />
          </Row>
        </Card>
      ) : null}

      {showGuide ? (
        <Card style={{ backgroundColor: colors.accentSoft, borderColor: colors.accentSoft }}>
          <Row>
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong">{L('جرّب طلبك الأول', 'Try your first order')}</Txt>
              <Txt variant="small" tone="muted">
                {L('خمس خطوات في دقيقة، على هاتفك فقط. لا سائق ولا رسالة ولا مال.', 'Five steps in a minute, on your phone only. No driver, no message, no money.')}
              </Txt>
            </View>
            <IconButton icon="close" tone="muted" label={L('إخفاء', 'Hide')} onPress={() => setGuideClosed('1')} />
          </Row>
          <Button variant="primary" icon="play" title={L('ابدأ التجربة', 'Start')} onPress={() => go('/practice')} />
        </Card>
      ) : null}
      <InviteCodeCard />

      <View style={{ backgroundColor: colors.hero, borderRadius: radii.xl, padding: space.xl, gap: space.lg }}>
        <Txt variant="heading" tone="onHero">
          {L('فلوسك', 'Your money')}
        </Txt>
        <Row gap={space.md} style={{ alignItems: 'flex-start' }}>
          <MoneyStep label={L('في طلبات جارية', 'In orders on the way')} amount={toLyd(sum(active))} />
          <Icon name="forward" color={colors.onHeroMuted} size={20} rtl />
          <MoneyStep label={L('من طلبات اليوم المسلّمة', 'From today’s deliveries')} amount={toLyd(sum(delivered))} highlight />
        </Row>
        <Txt variant="small" tone="onHeroMuted">
          {L('بعد خصم رسوم التوصيل التي عليك.', 'After the delivery fees you pay.')}
        </Txt>
        {money.data ? (
          <Card onPress={() => go('/money')} label={L('رصيدي والسحب', 'My balance and withdrawals')}>
            <Row>
              <View style={{ flex: 1 }}>
                <Txt variant="label" tone="muted">{L('رصيدك عند وصّلي', 'Your balance with Wasly')}</Txt>
                <Money amount={toLyd(money.data.cash + money.data.bank)} lang={lang} variant="heading" />
                <Txt variant="small" tone="muted">
                  {money.data.withdrawal?.status === 'ready'
                    ? L('مبلغك جاهز في المكتب', 'Your money is ready at the office')
                    : money.data.withdrawal
                      ? L('طلب السحب قيد التجهيز', 'Your withdrawal is being prepared')
                      : L('اسحب فلوسك واستلمها من المكتب', 'Withdraw and collect it at the office')}
                </Txt>
              </View>
              <Icon name="forward" color={colors.textMuted} size={20} rtl />
            </Row>
          </Card>
        ) : null}
      </View>

      {orders.error && !orders.data ? (
        <Card>
          <Txt>{L('تعذّر تحميل طلباتك. تحقق من الاتصال.', 'Couldn’t load your orders. Check your connection.')}</Txt>
          <Button variant="secondary" icon="repeat" title={L('حاول مجددًا', 'Try again')} onPress={() => orders.reload()} />
        </Card>
      ) : null}

      {needsYou.length ? (
        <Section title={L('يحتاج متابعتك', 'Needs you')} count={needsYou.length}>
          {needsYou.map((o) => (
            <OrderCard key={o.id} o={o} />
          ))}
        </Section>
      ) : null}

      <Section title={L('في الطريق', 'On the move')} count={active.length}>
        {active.length === 0 && orders.data ? <Txt tone="muted">{L('لا توجد طلبات جارية. اضغط «طلب جديد».', 'No orders on the move. Tap “New order”.')}</Txt> : null}
        {active.map((o) => (
          <OrderCard key={o.id} o={o} />
        ))}
      </Section>

      {delivered.length ? (
        <Section title={L('تم التسليم اليوم', 'Delivered today')} count={delivered.length}>
          {delivered.map((o) => (
            <OrderCard key={o.id} o={o} />
          ))}
        </Section>
      ) : null}

      {featuresOf(profile.data).invites ? (
        <Button variant="secondary" icon="share" title={L('ادعُ متجرًا أو سائقًا', 'Invite a shop or a driver')} onPress={() => go('/invite')} />
      ) : null}
      {featuresOf(profile.data).shopCards ? (
        <Button variant="secondary" icon="image" title={L('بطاقاتي للمشاركة', 'My cards to share')} onPress={() => go('/cards')} />
      ) : null}

      <Row style={{ justifyContent: 'center', flexWrap: 'wrap' }}>
        <Button variant="ghost" icon="list" title={L('كل الطلبات', 'All orders')} onPress={() => go('/orders')} />
        {SHOW_PROTOTYPES ? <Button variant="ghost" title={L('النماذج التجريبية', 'Prototypes')} onPress={() => go('/proto')} /> : null}
        <Button variant="ghost" title={L('تسجيل الخروج', 'Log out')} onPress={logout} />
      </Row>
    </Screen>
  );
}

export function OrderCard({ o }: { o: SellerOrder }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const st = statusText(o.status, L);
  const place = zoneName(o.drop.zone, lang) || o.drop.area || '';
  return (
    <Card onPress={() => go(`/orders/${o.id}`)} label={`${o.recipient.name}, ${st.long}`}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Row style={{ flex: 1 }}>
          <ParcelIcon size={o.parcel.size} px={32} color={colors.brand} fill={colors.brandSoft} />
          <View style={{ flex: 1 }}>
            <Txt variant="bodyStrong">{o.recipient.name}</Txt>
            <Txt variant="small" tone="muted">
              {[o.code, place].filter(Boolean).join(' · ')}
            </Txt>
          </View>
        </Row>
        <StatusBadge tone={st.tone} label={st.short} />
      </Row>
      {o.quote && o.status !== 'cancelled' ? (
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt variant="small" tone="muted">{L('يصلك', 'You receive')}</Txt>
          <Money amount={toLyd(o.quote.sellerReceives)} lang={lang} variant="bodyStrong" />
        </Row>
      ) : null}
    </Card>
  );
}

function MoneyStep({ label, amount, highlight }: { label: string; amount: number; highlight?: boolean }) {
  const { lang } = useL();
  return (
    <View style={{ flex: 1, gap: space.xxs }}>
      <Txt variant="label" tone="onHeroMuted">
        {label}
      </Txt>
      <Money amount={amount} lang={lang} tone={highlight ? 'accent' : 'onHero'} />
    </View>
  );
}

/** Every order, newest first, with filters. */
export function SellerOrdersScreen() {
  const { L } = useL();
  const sellerApi = useSellerApi();
  const { colors } = useTheme();
  const orders = useLoad(() => sellerApi.orders('?limit=100'));
  return (
    <Screen refreshControl={<RefreshControl refreshing={orders.loading && !!orders.data} onRefresh={orders.reload} tintColor={colors.brand} />}>
      <TopBarHome title={L('كل الطلبات', 'All orders')} />
      {orders.data?.orders.length === 0 ? <Txt tone="muted">{L('لا توجد طلبات بعد.', 'No orders yet.')}</Txt> : null}
      {orders.data?.orders.map((o) => <OrderCard key={o.id} o={o} />)}
    </Screen>
  );
}

export const TopBarHome = ({ title }: { title: string }) => <TopBar title={title} home="/home" />;
