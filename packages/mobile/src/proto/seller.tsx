import { useEffect, useMemo, useState } from 'react';
import { ScrollView, Share, View } from 'react-native';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { normalizeLibyanPhone } from '@wasly/shared';
import {
  Button,
  Card,
  Chip,
  Icon,
  IconButton,
  Logo,
  Money,
  PARCEL_SIZES,
  ParcelIcon,
  ParcelSize,
  RoadLine,
  Row,
  Screen,
  StatusBadge,
  StatusTone,
  Txt,
  useTheme,
} from '../ds';
import { radii, space } from '../ds/tokens';
import { useL } from './copy';
import { newOrderId, parseChat, PRICE, ProtoOrder, protoStore, SAMPLE_CHAT, Stage, STAGE_PROGRESS, useOrder, useOrders } from './store';
import { Field, ProtoNext, Section, Toggle, TopBar } from './ui';

const go = (href: string) => router.push(href as never);

/** What the seller receives for an order, and what the driver collects at the door. */
export function orderMoney(o: Pick<ProtoOrder, 'cash' | 'fee' | 'feePaidBy'>) {
  return {
    driverCollects: o.cash + (o.feePaidBy === 'customer' ? o.fee : 0),
    youReceive: o.cash - (o.feePaidBy === 'seller' ? o.fee : 0),
  };
}

function useStageText() {
  const { L } = useL();
  return (o: ProtoOrder): { tone: StatusTone; short: string; long: string } => {
    const d = o.driver?.name ?? '';
    switch (o.stage) {
      case 'searching':
        return { tone: 'waiting', short: L('نبحث عن سائق', 'Finding a driver'), long: L('نبحث عن سائق قريب منك', 'Finding a driver near you') };
      case 'toPickup':
        return { tone: 'moving', short: L('السائق قادم إليك', 'Driver on the way to you'), long: L(`${d} في الطريق إليك لاستلام الطلب`, `${d} is coming to pick it up`) };
      case 'pickedUp':
        return { tone: 'moving', short: L('في الطريق للزبون', 'On the way'), long: L(`الطلب مع ${d} في الطريق إلى ${o.recipientName}`, `${d} is taking it to ${o.recipientName}`) };
      case 'nearYou':
        return { tone: 'moving', short: L('قريب من الزبون', 'Almost there'), long: L(`${d} قريب من ${o.recipientName}`, `${d} is almost at ${o.recipientName}`) };
      case 'delivered':
        return { tone: 'done', short: L('تم التسليم', 'Delivered'), long: L(`وصل الطلب إلى ${o.recipientName}`, `Delivered to ${o.recipientName}`) };
      case 'attemptFailed':
        return { tone: 'problem', short: L('لم يرد الزبون', 'Customer didn’t answer'), long: L(`تعذّر الوصول إلى ${o.recipientName}`, `Couldn’t reach ${o.recipientName}`) };
    }
  };
}

function useStops() {
  const { L } = useL();
  return [L('طلب', 'Ordered'), L('استلام', 'Picked up'), L('في الطريق', 'On the way'), L('وصل', 'Delivered')];
}

/* ------------------------------------------------------------------ */
/* Today board                                                         */
/* ------------------------------------------------------------------ */

export function SellerToday() {
  const { L, lang } = useL();
  const { colors, dark, setPreference } = useTheme();
  const orders = useOrders();
  const stageText = useStageText();
  const stops = useStops();

  const active = orders.filter((o) => !['delivered', 'attemptFailed'].includes(o.stage));
  const needsYou = orders.filter((o) => o.stage === 'attemptFailed' || (o.askPin && !o.pinReceived && o.stage !== 'delivered'));
  const delivered = orders.filter((o) => o.stage === 'delivered');

  const withDrivers = orders
    .filter((o) => ['pickedUp', 'nearYou'].includes(o.stage))
    .reduce((s, o) => s + orderMoney(o).youReceive, 0);
  const comingToYou = delivered.reduce((s, o) => s + orderMoney(o).youReceive, 0);

  return (
    <Screen
      footer={<Button variant="accent" large icon="plus" title={L('طلب جديد', 'New order')} onPress={() => go('/proto/seller/new')} />}
    >
      <Row style={{ justifyContent: 'space-between' }}>
        <Logo size={40} latin={false} />
        <Row gap={0}>
          <IconButton
            icon={dark ? 'sun' : 'moon'}
            label={dark ? L('الوضع الفاتح', 'Light mode') : L('الوضع الداكن', 'Dark mode')}
            onPress={() => setPreference(dark ? 'light' : 'dark')}
          />
          <IconButton icon="store" label={L('متجري', 'My shop')} onPress={() => go('/proto')} />
        </Row>
      </Row>

      <View style={{ backgroundColor: colors.hero, borderRadius: radii.xl, padding: space.xl, gap: space.lg }}>
        <Txt variant="heading" tone="onHero">
          {L('فلوسك اليوم', 'Your money today')}
        </Txt>
        <Row gap={space.md} style={{ alignItems: 'flex-start' }}>
          <MoneyStep label={L('مع السائقين الآن', 'With drivers now')} amount={withDrivers} />
          <Icon name="forward" color={colors.onHeroMuted} size={20} />
          <MoneyStep label={L('يصلك يوم الخميس', 'Paid to you Thursday')} amount={comingToYou} highlight />
        </Row>
        <Txt variant="small" tone="onHeroMuted">
          {L('كل دينار يجمعه السائق يظهر هنا حتى يصل إليك.', 'Every dinar a driver collects shows here until it reaches you.')}
        </Txt>
      </View>

      {needsYou.length ? (
        <Section title={L('يحتاج قرارك', 'Needs you')} count={needsYou.length}>
          {needsYou.map((o) =>
            o.stage === 'attemptFailed' ? (
              <Card key={o.id} onPress={() => go(`/proto/seller/order/${o.id}`)} label={stageText(o).long}>
                <StatusBadge tone="problem" label={stageText(o).short} />
                <Txt variant="bodyStrong">{stageText(o).long}</Txt>
                <Txt variant="small" tone="muted">
                  {L('اتصل السائق 3 مرات وانتظر 10 دقائق. اختر: نحاول غدًا أو يرجع لك.', 'The driver called 3 times and waited 10 minutes. Choose: try tomorrow, or bring it back.')}
                </Txt>
              </Card>
            ) : (
              <Card key={o.id}>
                <StatusBadge tone="waiting" label={L('بانتظار الموقع', 'Waiting for location')} />
                <Txt variant="bodyStrong">
                  {L(`لم يصلنا موقع ${o.recipientName} بعد`, `No location from ${o.recipientName} yet`)}
                </Txt>
                <Button
                  variant="secondary"
                  icon="repeat"
                  title={L('أرسل تذكيرًا', 'Send a reminder')}
                  onPress={() => protoStore.update(o.id, { pinReceived: true, landmark: 'قرب مدرسة الأندلس' })}
                />
              </Card>
            ),
          )}
        </Section>
      ) : null}

      <Section title={L('في الطريق', 'On the move')} count={active.length}>
        {active.length === 0 ? (
          <Txt tone="muted">{L('لا توجد طلبات الآن. اضغط «طلب جديد».', 'No orders right now. Tap “New order”.')}</Txt>
        ) : null}
        {active.map((o) => (
          <Card key={o.id} onPress={() => go(`/proto/seller/order/${o.id}`)} label={`${o.recipientName}, ${stageText(o).long}`}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Row>
                <ParcelIcon size={o.size} px={32} color={colors.brand} fill={colors.brandSoft} />
                <View>
                  <Txt variant="bodyStrong">{o.recipientName}</Txt>
                  <Txt variant="small" tone="muted">
                    {o.area}
                  </Txt>
                </View>
              </Row>
              <StatusBadge tone={stageText(o).tone} label={stageText(o).short} />
            </Row>
            <RoadLine progress={STAGE_PROGRESS[o.stage]} stops={stops} vehicle={o.driver?.vehicle} label={stageText(o).long} />
            {o.minutesLeft ? (
              <Txt variant="small" tone="muted">
                {L(`يصل خلال ${o.minutesLeft} دقيقة تقريبًا`, `About ${o.minutesLeft} min to go`)}
              </Txt>
            ) : null}
          </Card>
        ))}
      </Section>

      <Section title={L('تم التسليم اليوم', 'Delivered today')} count={delivered.length}>
        {delivered.map((o) => (
          <Card key={o.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View>
                <Txt variant="bodyStrong">{o.recipientName}</Txt>
                <Txt variant="small" tone="muted">
                  {o.area}
                </Txt>
              </View>
              <Money amount={orderMoney(o).youReceive} lang={lang} variant="heading" />
            </Row>
            <StatusBadge tone="done" label={L('تم التسليم', 'Delivered')} />
            <Button variant="ghost" icon="repeat" title={L('أرسل مرة أخرى', 'Send again')} onPress={() => go(`/proto/seller/new?again=${o.id}`)} />
          </Card>
        ))}
      </Section>
    </Screen>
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

/* ------------------------------------------------------------------ */
/* New order: one screen                                               */
/* ------------------------------------------------------------------ */

export function SellerNewOrder({ againId }: { againId?: string }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const again = useOrder(againId);
  const [name, setName] = useState(again?.recipientName ?? '');
  const [phone, setPhone] = useState(again?.recipientPhone ?? '');
  const [area, setArea] = useState(again?.area ?? '');
  const [landmark, setLandmark] = useState(again?.landmark ?? '');
  const [askPin, setAskPin] = useState(again ? false : true);
  const [size, setSize] = useState<ParcelSize>(again?.size ?? 'shoebox');
  const [cash, setCash] = useState(again ? String(again.cash) : '');
  const [feePaidBy, setFeePaidBy] = useState<'customer' | 'seller'>(again?.feePaidBy ?? 'customer');
  const [pasted, setPasted] = useState<'clipboard' | 'sample' | null>(null);
  const [tried, setTried] = useState(false);

  const fee = PRICE[size];
  const phoneOk = !!normalizeLibyanPhone(phone);
  const placeOk = askPin || landmark.trim().length > 2;
  const cashNum = Number(cash.replace(/[^\d.]/g, '')) || 0;
  const money = orderMoney({ cash: cashNum, fee, feePaidBy });

  async function paste() {
    let text = '';
    try {
      text = await Clipboard.getStringAsync();
    } catch {
      text = '';
    }
    let parsed = parseChat(text);
    let source: 'clipboard' | 'sample' = 'clipboard';
    if (!parsed.recipientPhone) {
      parsed = parseChat(SAMPLE_CHAT);
      source = 'sample';
    }
    if (parsed.recipientName) setName(parsed.recipientName);
    if (parsed.recipientPhone) setPhone(parsed.recipientPhone);
    if (parsed.area) setArea(parsed.area);
    if (parsed.landmark) setLandmark(parsed.landmark);
    if (parsed.cash) setCash(String(parsed.cash));
    setPasted(source);
  }

  function submit() {
    setTried(true);
    if (!phoneOk || !placeOk) return;
    const id = newOrderId();
    protoStore.add({
      id,
      recipientName: name.trim() || L('الزبون', 'Customer'),
      recipientPhone: phone,
      landmark,
      area,
      size,
      cash: cashNum,
      fee,
      feePaidBy,
      askPin,
      pinReceived: !askPin,
      stage: 'searching',
    });
    router.replace(`/proto/seller/order/${id}` as never);
  }

  return (
    <Screen
      footer={
        <>
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt variant="small" tone="muted">
              {L('التوصيل', 'Delivery')} · {feePaidBy === 'customer' ? L('يدفعه الزبون', 'customer pays') : L('تدفعه أنت', 'you pay')}
            </Txt>
            <Money amount={fee} lang={lang} variant="bodyStrong" />
          </Row>
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt variant="small" tone="muted">
              {L('يجمع السائق من الزبون', 'Driver collects at the door')}
            </Txt>
            <Money amount={money.driverCollects} lang={lang} variant="bodyStrong" />
          </Row>
          <Button variant="accent" large icon="scooter" title={L('اطلب سائق', 'Get a driver')} onPress={submit} />
        </>
      }
    >
      <TopBar title={again ? L('أرسل مرة أخرى', 'Send again') : L('طلب جديد', 'New order')} />

      {!again ? (
        <Card style={{ backgroundColor: colors.brandSoft, borderColor: colors.brandSoft }}>
          <Txt variant="bodyStrong">{L('الطلب في محادثة واتساب أو ماسنجر؟', 'Order in a WhatsApp or Messenger chat?')}</Txt>
          <Txt variant="small" tone="muted">
            {L('انسخ رسالة الزبون ثم اضغط هنا. نملأ الرقم والاسم والمكان والمبلغ.', 'Copy the customer’s message, then tap here. We fill the number, name, place and amount.')}
          </Txt>
          <Button variant="primary" icon="paste" title={L('الصق من المحادثة', 'Paste from chat')} onPress={paste} />
          {pasted ? (
            <StatusBadge
              tone="done"
              label={pasted === 'clipboard' ? L('تمت التعبئة، راجعها', 'Filled in: check it') : L('تمت التعبئة من محادثة تجريبية', 'Filled from a sample chat')}
            />
          ) : null}
        </Card>
      ) : null}

      <Section title={L('إلى من؟', 'To whom?')}>
        <Field
          label={L('رقم هاتف الزبون', 'Customer’s phone')}
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
          placeholder="091 234 5678"
          ltr
          hint={tried && !phoneOk ? L('اكتب رقمًا ليبيًا صحيحًا، مثل 0912345678', 'Enter a valid Libyan number, like 0912345678') : undefined}
        />
        <Field label={L('الاسم (اختياري)', 'Name (optional)')} value={name} onChangeText={setName} />
      </Section>

      <Section title={L('إلى أين؟', 'Where to?')}>
        <Toggle
          label={L('اطلب من الزبون تحديد موقعه', 'Ask the customer for their location')}
          detail={L('نرسل له رابطًا يضع فيه الدبوس على الخريطة.', 'We text them a link to drop a pin on the map.')}
          value={askPin}
          onChange={setAskPin}
        />
        <Row gap={space.md} style={{ alignItems: 'flex-start' }}>
          <Field grow label={L('المنطقة', 'Area')} value={area} onChangeText={setArea} placeholder={L('سوق الجمعة', 'Souq al-Jumaa')} />
        </Row>
        <Field
          label={L('أقرب معلم', 'Nearest landmark')}
          value={landmark}
          onChangeText={setLandmark}
          placeholder={L('قرب جامع، مقابل صيدلية…', 'Near a mosque, opposite a pharmacy…')}
          hint={tried && !placeOk ? L('اكتب معلمًا قريبًا، أو اطلب الموقع من الزبون', 'Add a landmark, or ask the customer for their location') : undefined}
        />
      </Section>

      <Section title={L('حجم الطرد', 'Parcel size')}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }} accessibilityRole="radiogroup">
          {PARCEL_SIZES.map((s) => (
            <Chip key={s} label={sizeLabel(s, L)} selected={size === s} onPress={() => setSize(s)}>
              <ParcelIcon size={s} px={40} color={size === s ? colors.brand : colors.textMuted} fill={size === s ? colors.surface : colors.surfaceMuted} />
            </Chip>
          ))}
        </ScrollView>
      </Section>

      <Section title={L('الفلوس', 'Money')}>
        <Field
          label={L('المبلغ الذي يجمعه السائق (د.ل)', 'Amount the driver collects (LYD)')}
          value={cash}
          onChangeText={setCash}
          keyboardType="numeric"
          placeholder="0"
          ltr
          hint={L('اتركه 0 إذا دفع الزبون مسبقًا.', 'Leave 0 if the customer already paid.')}
        />
        <Txt variant="label">{L('من يدفع التوصيل؟', 'Who pays for delivery?')}</Txt>
        <Row accessibilityRole="radiogroup">
          <Chip label={L('الزبون', 'Customer')} selected={feePaidBy === 'customer'} onPress={() => setFeePaidBy('customer')} />
          <Chip label={L('أنا', 'Me')} selected={feePaidBy === 'seller'} onPress={() => setFeePaidBy('seller')} />
        </Row>
      </Section>
    </Screen>
  );
}

function sizeLabel(s: ParcelSize, L: (a: string, e: string) => string) {
  return {
    envelope: L('ظرف', 'Envelope'),
    shoebox: L('علبة', 'Box'),
    suitcase: L('حقيبة', 'Bag'),
    fridge: L('كبير', 'Large'),
    pallet: L('بضاعة', 'Stock'),
  }[s];
}

/* ------------------------------------------------------------------ */
/* One order                                                           */
/* ------------------------------------------------------------------ */

const NEXT: Partial<Record<Stage, Stage>> = { searching: 'toPickup', toPickup: 'pickedUp', pickedUp: 'nearYou', nearYou: 'delivered' };

function advance(o: ProtoOrder) {
  const stage = NEXT[o.stage];
  if (!stage) return;
  protoStore.update(o.id, {
    stage,
    driver: o.driver ?? { name: 'علي', vehicle: o.size === 'fridge' || o.size === 'pallet' ? 'car' : 'scooter', plate: '5-123456', rating: 4.9 },
    minutesLeft: stage === 'toPickup' ? 6 : stage === 'pickedUp' ? 18 : stage === 'nearYou' ? 3 : undefined,
  });
}

export function SellerOrder({ id }: { id: string }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const o = useOrder(id);
  const stageText = useStageText();
  const stops = useStops();

  // Prototype: a driver accepts a few seconds after the order goes out.
  useEffect(() => {
    if (o?.stage !== 'searching') return;
    const t = setTimeout(() => advance(o), 3500);
    return () => clearTimeout(t);
  }, [o]);

  const money = useMemo(() => (o ? orderMoney(o) : null), [o]);
  if (!o || !money) return null;
  const st = stageText(o);

  if (o.stage === 'delivered') {
    return (
      <Screen
        footer={
          <>
            <Button variant="accent" large icon="repeat" title={L('أرسل مرة أخرى', 'Send again')} onPress={() => router.replace(`/proto/seller/new?again=${o.id}` as never)} />
            <Button variant="ghost" title={L('رجوع إلى اليوم', 'Back to today')} onPress={() => router.replace('/proto/seller' as never)} />
          </>
        }
      >
        <TopBar title={o.id} />
        <View style={{ backgroundColor: colors.successSoft, borderRadius: radii.xl, padding: space.xl, alignItems: 'center', gap: space.md }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="check" color={colors.surface} size={40} strokeWidth={3} />
          </View>
          <Txt variant="title" accessibilityRole="header">
            {L('تم التسليم', 'Delivered')}
          </Txt>
          <Txt tone="muted" style={{ textAlign: 'center' }}>
            {L(`وصل الطلب إلى ${o.recipientName}، وجمع ${o.driver?.name} المبلغ.`, `${o.recipientName} has the order and ${o.driver?.name} collected the money.`)}
          </Txt>
        </View>
        <Card>
          <Txt variant="label" tone="muted">
            {L('يصلك يوم الخميس', 'Paid to you on Thursday')}
          </Txt>
          <Money amount={money.youReceive} lang={lang} variant="display" tone="brand" />
          <Txt variant="small" tone="muted">
            {L('نقدًا من مكتب وصّلي أو تحويلًا إلى حسابك.', 'In cash at the Wasly office or by bank transfer.')}
          </Txt>
        </Card>
        <Card>
          <Txt variant="bodyStrong">{L(`كيف كان ${o.driver?.name}؟`, `How was ${o.driver?.name}?`)}</Txt>
          <Row gap={space.xs}>
            {[1, 2, 3, 4, 5].map((n) => (
              <IconButton key={n} icon="star" label={L(`${n} من 5`, `${n} of 5`)} onPress={() => undefined} tone="brand" />
            ))}
          </Row>
        </Card>
      </Screen>
    );
  }

  return (
    <Screen
      footer={
        <Button
          variant="secondary"
          icon="share"
          title={L('شارك رابط التتبع مع الزبون', 'Share the tracking link')}
          onPress={() => Share.share({ message: `https://wasl.com.ly/t/${o.id}` }).catch(() => undefined)}
        />
      }
    >
      <TopBar title={o.id} />
      <View style={{ backgroundColor: o.stage === 'attemptFailed' ? colors.dangerSoft : colors.hero, borderRadius: radii.xl, padding: space.xl, gap: space.md }}>
        {o.stage === 'attemptFailed' ? (
          <StatusBadge tone="problem" label={st.short} />
        ) : null}
        <Txt variant="title" tone={o.stage === 'attemptFailed' ? 'default' : 'onHero'} accessibilityLiveRegion="polite">
          {st.long}
        </Txt>
        {o.stage !== 'attemptFailed' ? (
          <RoadLine progress={STAGE_PROGRESS[o.stage]} stops={stops} vehicle={o.driver?.vehicle} onHero label={st.long} />
        ) : null}
        {o.minutesLeft && o.stage !== 'attemptFailed' ? (
          <Txt tone="onHeroMuted">{L(`يصل خلال ${o.minutesLeft} دقيقة تقريبًا`, `About ${o.minutesLeft} min to go`)}</Txt>
        ) : null}
      </View>

      {o.stage === 'attemptFailed' ? (
        <Card>
          <Txt variant="bodyStrong">{L('ما الذي حدث؟', 'What happened?')}</Txt>
          <Txt variant="small" tone="muted">
            {L('اتصل السائق 3 مرات (2:10، 2:14، 2:19) وانتظر 10 دقائق عند الباب، وصوّر المكان.', 'The driver called 3 times (2:10, 2:14, 2:19), waited 10 minutes at the door and took a photo.')}
          </Txt>
          <Button variant="primary" icon="clock" title={L('حاول مرة أخرى غدًا', 'Try again tomorrow')} onPress={() => protoStore.update(o.id, { stage: 'searching', driver: undefined })} />
          <Button variant="secondary" icon="undo" title={L('أرجعه لي', 'Bring it back to me')} onPress={() => router.replace('/proto/seller' as never)} />
          <Button variant="ghost" icon="phone" title={L(`اتصل بـ${o.recipientName} بنفسك`, `Call ${o.recipientName} yourself`)} onPress={() => undefined} />
        </Card>
      ) : null}

      {o.driver ? (
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <Row gap={space.md}>
              <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: colors.brandSoft, alignItems: 'center', justifyContent: 'center' }}>
                <Txt variant="heading" tone="brand">
                  {o.driver.name.slice(0, 1)}
                </Txt>
              </View>
              <View>
                <Txt variant="bodyStrong">{o.driver.name}</Txt>
                <Txt variant="small" tone="muted">
                  {o.driver.vehicle === 'car' ? L('سيارة', 'Car') : L('دراجة', 'Scooter')} · {o.driver.plate} · ★ {o.driver.rating}
                </Txt>
              </View>
            </Row>
            <Row gap={0}>
              <IconButton icon="chat" label={L(`راسل ${o.driver.name}`, `Message ${o.driver.name}`)} onPress={() => undefined} />
              <IconButton icon="phone" label={L(`اتصل بـ${o.driver.name}`, `Call ${o.driver.name}`)} onPress={() => undefined} />
            </Row>
          </Row>
        </Card>
      ) : (
        <Card>
          <Txt tone="muted">{L('عادة يقبل سائق خلال دقيقتين.', 'A driver usually accepts within 2 minutes.')}</Txt>
          <Button
            variant="ghost"
            icon="close"
            title={L('ألغِ الطلب', 'Cancel the order')}
            hint={L('مجاني قبل أن يقبله سائق', 'Free until a driver accepts')}
            onPress={() => router.replace('/proto/seller' as never)}
          />
        </Card>
      )}

      <Card>
        <Txt variant="label" tone="muted">
          {L('الزبون', 'Customer')}
        </Txt>
        <Txt variant="bodyStrong">
          {o.recipientName} · <Txt style={{ writingDirection: 'ltr' }}>{o.recipientPhone}</Txt>
        </Txt>
        <Txt variant="small" tone="muted">
          {[o.area, o.landmark].filter(Boolean).join('، ')}
        </Txt>
        {o.askPin ? (
          <StatusBadge tone={o.pinReceived ? 'done' : 'waiting'} label={o.pinReceived ? L('وصلنا الموقع على الخريطة', 'Pin received') : L('بانتظار الموقع من الزبون', 'Waiting for their pin')} />
        ) : null}
        {o.askPin && !o.pinReceived ? (
          <Button variant="ghost" icon="repeat" title={L('أرسل رابط الموقع مرة أخرى', 'Resend the location link')} onPress={() => protoStore.update(o.id, { pinReceived: true })} />
        ) : null}
      </Card>

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt tone="muted">{L('يجمع السائق', 'Driver collects')}</Txt>
          <Money amount={money.driverCollects} lang={lang} variant="bodyStrong" />
        </Row>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt tone="muted">{L('التوصيل', 'Delivery')}</Txt>
          <Money amount={o.fee} lang={lang} variant="bodyStrong" />
        </Row>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt variant="bodyStrong">{L('يصلك', 'You receive')}</Txt>
          <Money amount={money.youReceive} lang={lang} variant="heading" tone="brand" />
        </Row>
      </Card>

      {NEXT[o.stage] ? <ProtoNext onPress={() => advance(o)} /> : null}
    </Screen>
  );
}
