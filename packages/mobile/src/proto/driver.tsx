import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import Svg, { Rect } from 'react-native-svg';
import {
  Button,
  Card,
  Icon,
  IconButton,
  Logo,
  Money,
  ParcelIcon,
  RoadLine,
  Row,
  Screen,
  StatusBadge,
  SwipeToConfirm,
  Txt,
  useTheme,
} from '../ds';
import { radii, space } from '../ds/tokens';
import { useL } from './copy';
import { ProtoNext, Section, TopBar } from './ui';

const go = (href: string) => router.push(href as never);

/** The sample offer the driver prototype runs on. */
const OFFER = {
  id: 'WS-4830',
  shop: 'لينا بوتيك',
  pickupArea: 'حي دمشق',
  pickupLandmark: 'مقابل صيدلية الشفاء',
  dropArea: 'سوق الجمعة',
  dropLandmark: 'قرب جامع مولاي محمد',
  km: 6.4,
  minutes: 22,
  earn: 11,
  collect: 100,
  size: 'shoebox' as const,
  recipient: 'ريم',
};

const CASH_LIMIT = 500;
let cashInHand = 340;

/* ------------------------------------------------------------------ */
/* Home: online toggle, cash meter                                     */
/* ------------------------------------------------------------------ */

export function DriverHome() {
  const { L, lang } = useL();
  const { colors, dark, setPreference } = useTheme();
  const [online, setOnline] = useState(true);
  return (
    <Screen
      footer={
        online ? (
          <Button variant="accent" large icon="bell" title={L('النموذج: وصل عرض جديد', 'Prototype: a new offer arrives')} onPress={() => go('/proto/driver/offer')} />
        ) : undefined
      }
    >
      <Row style={{ justifyContent: 'space-between' }}>
        <Logo size={40} latin={false} />
        <IconButton
          icon={dark ? 'sun' : 'moon'}
          label={dark ? L('الوضع الفاتح', 'Light mode') : L('الوضع الداكن', 'Dark mode')}
          onPress={() => setPreference(dark ? 'light' : 'dark')}
        />
      </Row>

      <View style={{ backgroundColor: online ? colors.hero : colors.surfaceMuted, borderRadius: radii.xl, padding: space.xl, gap: space.md }}>
        <StatusBadge tone={online ? 'done' : 'waiting'} label={online ? L('متاح للطلبات', 'Online') : L('غير متاح', 'Offline')} />
        <Txt variant="title" tone={online ? 'onHero' : 'default'}>
          {online ? L('ننتظر لك طلبًا قريبًا…', 'Looking for an order near you…') : L('لن تصلك طلبات الآن', 'You won’t get orders now')}
        </Txt>
        <Button
          variant={online ? 'secondary' : 'primary'}
          title={online ? L('أوقف استلام الطلبات', 'Go offline') : L('ابدأ استلام الطلبات', 'Go online')}
          onPress={() => setOnline(!online)}
        />
      </View>

      <CashMeter />

      <Section title={L('اليوم', 'Today')}>
        <Row gap={space.md}>
          <Card style={{ flex: 1 }}>
            <Txt variant="label" tone="muted">
              {L('أرباحك', 'You earned')}
            </Txt>
            <Money amount={86} lang={lang} variant="title" tone="brand" />
          </Card>
          <Card style={{ flex: 1 }}>
            <Txt variant="label" tone="muted">
              {L('طلبات', 'Orders')}
            </Txt>
            <Txt variant="title">7</Txt>
          </Card>
        </Row>
      </Section>
    </Screen>
  );
}

function CashMeter() {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const share = Math.min(1, cashInHand / CASH_LIMIT);
  const high = share >= 0.8;
  return (
    <Card onPress={() => go('/proto/driver/cash')} label={L('الكاش معك', 'Cash with you')}>
      <Row style={{ justifyContent: 'space-between' }}>
        <Row>
          <Icon name="cash" color={colors.brand} />
          <Txt variant="bodyStrong">{L('الكاش معك', 'Cash with you')}</Txt>
        </Row>
        <Icon name="forward" color={colors.textMuted} size={20} />
      </Row>
      <Row style={{ alignItems: 'flex-end', gap: space.xs }}>
        <Money amount={cashInHand} lang={lang} variant="title" />
        <Txt variant="small" tone="muted" style={{ paddingBottom: 4 }}>
          {L(`من ${CASH_LIMIT}`, `of ${CASH_LIMIT}`)}
        </Txt>
      </Row>
      <View
        accessible
        accessibilityRole="progressbar"
        accessibilityLabel={L('الكاش من الحد', 'Cash against the limit')}
        accessibilityValue={{ min: 0, max: CASH_LIMIT, now: cashInHand }}
        style={{ height: 10, borderRadius: 5, backgroundColor: colors.surfaceMuted, flexDirection: 'row', overflow: 'hidden' }}
      >
        <View style={{ width: `${share * 100}%`, backgroundColor: high ? colors.warning : colors.brand }} />
      </View>
      {high ? (
        <StatusBadge tone="waiting" label={L('سلّم الكاش قريبًا لتستمر الطلبات', 'Hand in cash soon to keep getting orders')} />
      ) : (
        <Txt variant="small" tone="muted">
          {L('عند الحد تتوقف الطلبات التي فيها كاش حتى تسلّمه.', 'At the limit, cash orders pause until you hand it in.')}
        </Txt>
      )}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Offer card                                                          */
/* ------------------------------------------------------------------ */

export function DriverOffer() {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const [left, setLeft] = useState(30);

  useEffect(() => {
    if (left <= 0) {
      router.back();
      return;
    }
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);

  return (
    <Screen
      footer={
        <>
          <SwipeToConfirm label={L('اسحب لقبول الطلب', 'Swipe to accept')} onConfirm={() => router.replace('/proto/driver/trip' as never)} />
          <Button variant="ghost" title={L('تخطَّ هذا الطلب', 'Skip this one')} onPress={() => router.back()} />
        </>
      }
    >
      <View style={{ backgroundColor: colors.hero, borderRadius: radii.xl, padding: space.xl, gap: space.lg }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <StatusBadge tone="info" label={L('عرض جديد', 'New offer')} />
          <Txt variant="bodyStrong" tone="onHero" accessibilityLabel={L(`${left} ثانية متبقية`, `${left} seconds left`)}>
            {L(`${left} ث`, `${left}s`)}
          </Txt>
        </Row>
        <View style={{ height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.25)', flexDirection: 'row', overflow: 'hidden' }}>
          <View style={{ width: `${(left / 30) * 100}%`, backgroundColor: colors.accent }} />
        </View>
        <View style={{ gap: space.xxs }}>
          <Txt variant="label" tone="onHeroMuted">
            {L('تربح', 'You earn')}
          </Txt>
          <Money amount={OFFER.earn} lang={lang} variant="display" tone="accent" />
        </View>
        <Row gap={space.lg}>
          <Txt tone="onHero">{L(`${OFFER.km} كم`, `${OFFER.km} km`)}</Txt>
          <Txt tone="onHero">{L(`حوالي ${OFFER.minutes} دقيقة`, `About ${OFFER.minutes} min`)}</Txt>
        </Row>
      </View>

      <Card>
        <Stop icon="store" title={L(`استلام · ${OFFER.pickupArea}`, `Pick up · ${OFFER.pickupArea}`)} detail={`${OFFER.shop} — ${OFFER.pickupLandmark}`} />
        <View style={{ height: 20, borderStartWidth: 2, borderColor: colors.border, borderStyle: 'dashed', marginStart: 11 }} />
        <Stop icon="pin" title={L(`تسليم · ${OFFER.dropArea}`, `Drop off · ${OFFER.dropArea}`)} detail={OFFER.dropLandmark} accent />
      </Card>

      <Row gap={space.md}>
        <Card style={{ flex: 1, alignItems: 'center' }}>
          <ParcelIcon size={OFFER.size} px={40} color={colors.brand} fill={colors.brandSoft} />
          <Txt variant="label">{L('علبة متوسطة', 'Medium box')}</Txt>
        </Card>
        <Card style={{ flex: 1, alignItems: 'center' }}>
          <Icon name="cash" color={colors.brand} size={40} strokeWidth={1.8} />
          <Txt variant="label">
            {L('تجمع', 'Collect')} <Money amount={OFFER.collect} lang={lang} variant="label" />
          </Txt>
        </Card>
      </Row>
    </Screen>
  );
}

function Stop({ icon, title, detail, accent }: { icon: 'store' | 'pin'; title: string; detail: string; accent?: boolean }) {
  const { colors } = useTheme();
  return (
    <Row gap={space.md} style={{ alignItems: 'flex-start' }}>
      <Icon name={icon} color={accent ? colors.warning : colors.brand} />
      <View style={{ flex: 1 }}>
        <Txt variant="bodyStrong">{title}</Txt>
        <Txt variant="small" tone="muted">
          {detail}
        </Txt>
      </View>
    </Row>
  );
}

/* ------------------------------------------------------------------ */
/* Trip: one button per step                                           */
/* ------------------------------------------------------------------ */

type Step = 'toShop' | 'atShop' | 'toCustomer' | 'atCustomer' | 'noAnswer' | 'done' | 'failed';

export function DriverTrip() {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const [step, setStep] = useState<Step>('toShop');
  const [calls, setCalls] = useState(0);
  const [waited, setWaited] = useState(0);
  const [photo, setPhoto] = useState(false);

  // Prototype: the 10-minute wait runs as 10 seconds.
  useEffect(() => {
    if (step !== 'noAnswer' || waited >= 10) return;
    const t = setTimeout(() => setWaited((w) => w + 1), 1000);
    return () => clearTimeout(t);
  }, [step, waited]);

  const stops = [L('استلام', 'Pick up'), L('في الطريق', 'On the way'), L('تسليم', 'Drop off')];
  const progress = { toShop: 0.1, atShop: 0.3, toCustomer: 0.6, atCustomer: 0.95, noAnswer: 0.95, done: 1, failed: 0.95 }[step];
  const atShopSide = step === 'toShop' || step === 'atShop';

  if (step === 'done') {
    return (
      <Screen footer={<Button variant="primary" large title={L('العودة للطلبات', 'Back to orders')} onPress={() => router.replace('/proto/driver' as never)} />}>
        <View style={{ backgroundColor: colors.successSoft, borderRadius: radii.xl, padding: space.xl, alignItems: 'center', gap: space.md }}>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.success, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name="check" color={colors.surface} size={40} strokeWidth={3} />
          </View>
          <Txt variant="title">{L('أحسنت! تم التسليم', 'Nice! Delivered')}</Txt>
          <Row>
            <Txt tone="muted">{L('ربحت', 'You earned')}</Txt>
            <Money amount={OFFER.earn} lang={lang} variant="heading" tone="brand" />
          </Row>
        </View>
        <CashMeter />
      </Screen>
    );
  }

  const canFail = calls >= 3 && waited >= 10 && photo;

  return (
    <Screen
      footer={
        <>
          {step === 'toShop' && <Button variant="accent" large icon="store" title={L('وصلت للمحل', 'I’m at the shop')} onPress={() => setStep('atShop')} />}
          {step === 'atShop' && <Button variant="accent" large icon="parcel" title={L('استلمت الطلب', 'I have the parcel')} onPress={() => setStep('toCustomer')} />}
          {step === 'toCustomer' && <Button variant="accent" large icon="pin" title={L('وصلت عند الزبون', 'I’m at the customer')} onPress={() => setStep('atCustomer')} />}
          {step === 'atCustomer' && (
            <>
              <SwipeToConfirm
                label={L(`اسحب: سلّمت واستلمت ${OFFER.collect} د.ل`, `Swipe: handed over, got LYD ${OFFER.collect}`)}
                onConfirm={() => {
                  cashInHand += OFFER.collect;
                  setStep('done');
                }}
              />
              <Button variant="ghost" title={L('الزبون لا يرد', 'Customer doesn’t answer')} onPress={() => setStep('noAnswer')} />
            </>
          )}
          {step === 'noAnswer' && (
            <Button
              variant="danger"
              large
              icon="undo"
              disabled={!canFail}
              title={L('تعذّر التسليم، أرجعه', 'Can’t deliver, return it')}
              hint={L('يتفعل بعد 3 اتصالات و10 دقائق انتظار وصورة', 'Unlocks after 3 calls, 10 minutes and a photo')}
              onPress={() => router.replace('/proto/driver' as never)}
            />
          )}
        </>
      }
    >
      <TopBar title={OFFER.id} />
      <RoadLine progress={progress} stops={stops} label={L('تقدم الرحلة', 'Trip progress')} />

      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Txt variant="label" tone="muted">
              {atShopSide ? L('اذهب إلى', 'Go to') : L('سلّم إلى', 'Deliver to')}
            </Txt>
            <Txt variant="title">{atShopSide ? OFFER.shop : OFFER.recipient}</Txt>
            <Txt tone="muted">{atShopSide ? `${OFFER.pickupArea} — ${OFFER.pickupLandmark}` : `${OFFER.dropArea} — ${OFFER.dropLandmark}`}</Txt>
          </View>
        </Row>
        <Row>
          <View style={{ flex: 1 }}>
            <Button variant="primary" icon="navigate" title={L('خرائط', 'Navigate')} onPress={() => undefined} />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              variant="secondary"
              icon="phone"
              title={L('اتصال', 'Call')}
              onPress={() => (step === 'noAnswer' ? setCalls((c) => Math.min(3, c + 1)) : undefined)}
            />
          </View>
        </Row>
      </Card>

      {!atShopSide ? (
        <Card>
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt>{L('اجمع من الزبون', 'Collect from the customer')}</Txt>
            <Money amount={OFFER.collect} lang={lang} variant="title" />
          </Row>
        </Card>
      ) : null}

      {step === 'noAnswer' ? (
        <Card>
          <Txt variant="bodyStrong">{L('قبل الإرجاع، نحتاج إثبات المحاولة', 'Before returning, prove you tried')}</Txt>
          <Check done={calls >= 3} label={L(`اتصل 3 مرات (${calls}/3)`, `Call 3 times (${calls}/3)`)} />
          <Check done={waited >= 10} label={L(`انتظر 10 دقائق (${waited}/10)`, `Wait 10 minutes (${waited}/10)`)} />
          <Check done={photo} label={L('صوّر الباب أو المكان', 'Photo of the door or place')} />
          {!photo ? <Button variant="secondary" icon="camera" title={L('التقط صورة', 'Take a photo')} onPress={() => setPhoto(true)} /> : null}
          <Txt variant="small" tone="muted">
            {L('نرسل للتاجر ما حدث، ويختار هو: غدًا أو الإرجاع.', 'We tell the seller what happened; they choose: tomorrow or return.')}
          </Txt>
        </Card>
      ) : null}
    </Screen>
  );
}

function Check({ done, label }: { done: boolean; label: string }) {
  const { colors } = useTheme();
  return (
    <Row accessible accessibilityRole="checkbox" accessibilityState={{ checked: done }} accessibilityLabel={label}>
      <Icon name={done ? 'check' : 'clock'} color={done ? colors.success : colors.textMuted} size={20} />
      <Txt tone={done ? 'default' : 'muted'}>{label}</Txt>
    </Row>
  );
}

/* ------------------------------------------------------------------ */
/* Cash hand-in with QR                                                */
/* ------------------------------------------------------------------ */

export function DriverCash() {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const [handed, setHanded] = useState(false);
  const collected = [
    { id: 'WS-4809', who: 'هدى', amount: 110 },
    { id: 'WS-4811', who: 'أسماء', amount: 65 },
    { id: 'WS-4814', who: 'طارق', amount: 165 },
  ];
  return (
    <Screen>
      <TopBar title={L('سلّم الكاش', 'Hand in cash')} />
      {handed ? (
        <Card style={{ alignItems: 'center' }}>
          <Icon name="check" color={colors.success} size={48} strokeWidth={3} />
          <Txt variant="title">{L('تم استلام الكاش', 'Cash received')}</Txt>
          <Txt tone="muted">{L('سجّله أمين الصندوق. الكاش معك الآن 0 د.ل.', 'The cashier logged it. You now hold LYD 0.')}</Txt>
        </Card>
      ) : (
        <>
          <Card style={{ alignItems: 'center', gap: space.md }}>
            <Txt variant="label" tone="muted">
              {L('أظهر هذا الرمز لأمين الصندوق في المكتب', 'Show this code to the cashier at the office')}
            </Txt>
            <FakeQr />
            <Money amount={cashInHand} lang={lang} variant="display" />
            <Txt variant="small" tone="muted">
              {L('يقرأ الرمز ويعدّ المبلغ، ثم يصلك إشعار بالاستلام.', 'They scan it and count the money; you get a receipt notice.')}
            </Txt>
          </Card>
          <Section title={L('من أين جاء هذا الكاش', 'Where this cash came from')}>
            {collected.map((c) => (
              <Row key={c.id} style={{ justifyContent: 'space-between' }}>
                <Txt>
                  {c.who} · <Txt tone="muted">{c.id}</Txt>
                </Txt>
                <Money amount={c.amount} lang={lang} variant="bodyStrong" />
              </Row>
            ))}
          </Section>
          <ProtoNext
            label={L('النموذج: أمين الصندوق قرأ الرمز', 'Prototype: the cashier scanned it')}
            onPress={() => {
              cashInHand = 0;
              setHanded(true);
            }}
          />
        </>
      )}
    </Screen>
  );
}

/** A stand-in QR pattern; the real one encodes a signed hand-in token (step 6). */
function FakeQr() {
  const n = 21;
  const cells: { x: number; y: number }[] = [];
  let seed = 7;
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const finder = (x < 7 && y < 7) || (x >= n - 7 && y < 7) || (x < 7 && y >= n - 7);
      seed = (seed * 9301 + 49297) % 233280;
      if (!finder && seed / 233280 > 0.5) cells.push({ x, y });
    }
  const finder = (fx: number, fy: number) => (
    <>
      <Rect x={fx} y={fy} width={7} height={7} fill="#0B2F2C" />
      <Rect x={fx + 1} y={fy + 1} width={5} height={5} fill="#FFFFFF" />
      <Rect x={fx + 2} y={fy + 2} width={3} height={3} fill="#0B2F2C" />
    </>
  );
  return (
    <View style={{ backgroundColor: '#FFFFFF', padding: 12, borderRadius: radii.md }} accessible accessibilityLabel="QR">
      <Svg width={200} height={200} viewBox={`0 0 ${n} ${n}`}>
        {cells.map((c) => (
          <Rect key={`${c.x}-${c.y}`} x={c.x} y={c.y} width={1} height={1} fill="#0B2F2C" />
        ))}
        {finder(0, 0)}
        {finder(n - 7, 0)}
        {finder(0, n - 7)}
      </Svg>
    </View>
  );
}
