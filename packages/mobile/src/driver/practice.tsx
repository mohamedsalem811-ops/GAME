import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { errorMessage, OfferView } from '@wasly/shared';
import { Button, Card, Icon, Row, StatusBadge, SwipeToConfirm, Toggle, Txt, useTheme } from '../ds';
import { useAuth } from '../auth';
import { useL } from '../i18n';
import { PracticeFrame } from '../practice-frame';
import { DrivingCard } from './job';
import { OfferModal } from './work';

const STEPS = 9;
const CASH = 100;

/** A made-up order in the middle of Tripoli; it exists on this phone only. */
const offer = (): OfferView => ({
  id: 'practice',
  orderId: 'practice',
  code: 'W-0000',
  expiresAt: new Date(Date.now() + 120_000).toISOString(),
  secondsLeft: 120,
  totalSeconds: 120,
  earnings: 12_000,
  cashToCollect: CASH * 1000,
  toPickupMeters: 900,
  tripMeters: 4200,
  pickupZone: { nameAr: 'وسط المدينة', nameEn: 'City centre' },
  dropZone: { nameAr: 'قرجي', nameEn: 'Gurji' },
  pickupAt: { lat: 32.8925, lng: 13.1802 },
  dropNear: null,
  vehicle: 'motorbike',
  parcel: { size: 'shoebox', pieces: 1, weightKg: 1 },
  photoUrl: null,
  handling: ['fragile'],
});

/** The driver's first delivery, played on the phone: from the offer to the door, then the two hard cases. */
export function DriverPracticeScreen() {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const { request } = useAuth();
  const [step, setStep] = useState(1);
  const [sample] = useState(offer);
  const [offering, setOffering] = useState(false);
  const [missed, setMissed] = useState(false);
  const [photo, setPhoto] = useState(false);
  const [cash, setCash] = useState(false);
  const [answer, setAnswer] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const next = () => {
    setPhoto(false);
    setAnswer(null);
    setStep((s) => s + 1);
  };
  const swipe = (label: string) => <SwipeToConfirm key={step} label={label} onConfirm={next} />;
  const nextButton = (disabled = false) => <Button variant="accent" large icon="forward" title={L('التالي', 'Next')} onPress={next} disabled={disabled} />;
  const nothing = () => undefined;

  async function finish() {
    setBusy(true);
    setError(null);
    try {
      await request('/driver/practice', { method: 'POST' });
      router.dismissTo('/home' as never);
    } catch (e) {
      setError((e as { code?: string }).code ?? 'network');
      setBusy(false);
    }
  }

  const camera = (what: string) => (
    <Card>
      <Row>
        <Icon name={photo ? 'check' : 'camera'} color={photo ? colors.success : colors.brand} size={28} />
        <Txt variant="bodyStrong" style={{ flex: 1 }}>{photo ? L('الصورة جاهزة', 'Photo ready') : what}</Txt>
      </Row>
      {!photo ? <Button variant="primary" icon="camera" title={L('التقط صورة (تجربة)', 'Take a photo (practice)')} onPress={() => setPhoto(true)} /> : null}
    </Card>
  );

  /** A question with one right answer, and why. */
  const question = (options: { id: string; text: string; right?: boolean; why: string }[]) => (
    <>
      {options.map((o) => (
        <Card key={o.id} onPress={() => setAnswer(o.id)} label={o.text} style={answer === o.id ? { borderColor: o.right ? colors.success : colors.danger, borderWidth: 2 } : undefined}>
          <Txt variant="bodyStrong">{o.text}</Txt>
          {answer === o.id ? (
            <View style={{ alignItems: 'flex-start', gap: 4 }} accessibilityLiveRegion="polite">
              <StatusBadge tone={o.right ? 'done' : 'problem'} label={o.right ? L('صحيح', 'Right') : L('ليس هكذا', 'Not this one')} />
              <Txt>{o.why}</Txt>
            </View>
          ) : null}
        </Card>
      ))}
    </>
  );

  if (step === 1) {
    return (
      <PracticeFrame
        step={1}
        steps={STEPS}
        title={missed ? L('فاتك العرض، لا بأس', 'The offer went, no problem') : L('هكذا يصلك طلب', 'This is how an order arrives')}
        text={L('يرن الهاتف وترى ربحك والمسافة. اسحب للقبول قبل أن ينتهي الوقت.', 'The phone rings and shows what you earn and how far it is. Swipe to accept before time runs out.')}
        footer={<Button variant="accent" large icon="bell" title={L('أرني العرض', 'Show me the offer')} onPress={() => setOffering(true)} />}
      >
        {offering ? (
          <OfferModal
            offer={sample}
            practice
            onAccept={() => {
              setOffering(false);
              next();
            }}
            onReject={() => {
              setOffering(false);
              setMissed(true);
            }}
            onTimeout={() => {
              setOffering(false);
              setMissed(true);
            }}
          />
        ) : null}
      </PracticeFrame>
    );
  }
  if (step === 2 || step === 4) {
    const shop = step === 2;
    return (
      <PracticeFrame
        step={step}
        steps={STEPS}
        title={shop ? L('اذهب إلى المتجر', 'Go to the shop') : L('اذهب إلى الزبون', 'Go to the customer')}
        text={L('زر الخريطة يفتح الطريق في الطلب الحقيقي. عندما تصل، اسحب «وصلت».', 'On a real order the map button opens the way. When you arrive, swipe “I’ve arrived”.')}
        footer={swipe(shop ? L('وصلت إلى المتجر', 'I’ve arrived at the shop') : L('وصلت إلى الزبون', 'I’ve arrived at the customer'))}
      >
        <DrivingCard
          headline={shop ? L('إلى الاستلام', 'To the pickup') : L('إلى الزبون', 'To the recipient')}
          code="W-0000"
          place={shop ? L('متجر تجريبي', 'Practice shop') : L('زبون تجريبي', 'Practice customer')}
          detail={shop ? L('وسط المدينة', 'City centre') : L('قرجي — قرب الجامع', 'Gurji — near the mosque')}
          note={shop ? null : L('قابل للكسر: سُق على مهل', 'Fragile: drive gently')}
          nav="32.8925,13.1802"
          callLabel={shop ? L('اتصل بالتاجر', 'Call the seller') : L('اتصل بالزبون', 'Call the recipient')}
          onCall={nothing}
          onOpen={nothing}
        />
      </PracticeFrame>
    );
  }
  if (step === 3) {
    return (
      <PracticeFrame
        step={3}
        steps={STEPS}
        title={L('استلم الطرد وصوّره', 'Take the parcel and photograph it')}
        text={L('عُدّ القطع أمام التاجر، وصوّر الطرد. الصورة تحميك إن قيل إنه كان تالفًا.', 'Count the pieces with the seller and photograph the parcel. The photo protects you if someone says it was damaged.')}
        footer={photo ? swipe(L('اسحب: استلمت الطرد', 'Swipe: picked up')) : undefined}
      >
        {camera(L('صوّر الطرد قبل أن تحمله', 'Photograph the parcel before you carry it'))}
      </PracticeFrame>
    );
  }
  if (step === 5) {
    return (
      <PracticeFrame
        step={5}
        steps={STEPS}
        title={L('النقود أولًا، ثم الطرد', 'Cash first, then the parcel')}
        text={L(`عُدّ ${CASH} د.ل أمام الزبون، ثم سلّمه الطرد وصوّره.`, `Count LYD ${CASH} in front of the customer, then hand over the parcel and photograph it.`)}
        footer={cash && photo ? swipe(L('اسحب: سلّمت الطرد', 'Swipe: delivered')) : undefined}
      >
        <Card>
          <Toggle label={L(`استلمت ${CASH} د.ل نقدًا`, `I collected ${CASH} LYD in cash`)} value={cash} onChange={setCash} />
        </Card>
        {camera(L('صورة التسليم', 'Delivery photo'))}
      </PracticeFrame>
    );
  }
  if (step === 6) {
    return (
      <PracticeFrame
        step={6}
        steps={STEPS}
        title={L('لمن هذه النقود؟', 'Whose cash is this?')}
        text={L(`معك الآن ${CASH} د.ل من الزبون.`, `You now hold LYD ${CASH} from the customer.`)}
        footer={nextButton(answer !== 'wasly')}
      >
        {question([
          { id: 'mine', text: L('كلها لي', 'All mine'), why: L('ربحك جزء منها فقط. الباقي للتاجر ووصّلي.', 'Only your earnings are yours. The rest belongs to the seller and Wasly.') },
          { id: 'wasly', right: true, text: L('أسلّمها في المكتب في موعدها', 'I hand it in at the office on time'), why: L('التطبيق يحسب ما عليك بعد خصم ربحك، ويذكّرك بالموعد.', 'The app works out what you owe after your earnings, and reminds you when.') },
        ])}
      </PracticeFrame>
    );
  }
  if (step === 7) {
    return (
      <PracticeFrame
        step={7}
        steps={STEPS}
        title={L('الزبون لا يرد. ماذا تفعل؟', 'The customer doesn’t answer. What do you do?')}
        text={L('أنت أمام الباب ومعك الطرد.', 'You are at the door with the parcel.')}
        footer={nextButton(answer !== 'call')}
      >
        {question([
          { id: 'leave', text: L('أترك الطرد عند الباب', 'Leave the parcel at the door'), why: L('لا تتركه أبدًا: يضيع الطرد وتتحمّل قيمته.', 'Never leave it: it can go missing and you answer for it.') },
          {
            id: 'call',
            right: true,
            text: L('أتصل من التطبيق وأنتظر', 'Call from the app and wait'),
            why: L('التطبيق يعدّ مكالماتك ووقت الانتظار. بعدها اضغط «لم أستطع التسليم»، صوّر المكان، وأرجع الطرد للتاجر.', 'The app counts your calls and the wait. Then tap “I couldn’t deliver”, photograph the place, and take the parcel back to the seller.'),
          },
        ])}
      </PracticeFrame>
    );
  }
  if (step === 8) {
    return (
      <PracticeFrame
        step={8}
        steps={STEPS}
        title={L('الزبون رفض الطرد. ماذا تفعل؟', 'The customer refuses the parcel. What do you do?')}
        text={L('يقول إنه لا يريده.', 'They say they don’t want it.')}
        footer={nextButton(answer !== 'reason')}
      >
        {question([
          { id: 'argue', text: L('أناقشه حتى يأخذه', 'Argue until they take it'), why: L('كن لطيفًا ولا تجادل. الأمر بين الزبون والتاجر.', 'Stay polite and don’t argue. It is between the customer and the seller.') },
          {
            id: 'reason',
            right: true,
            text: L('أختار «رفض الاستلام» وأرجعه للتاجر', 'Choose “refused” and take it back to the seller'),
            why: L('لا تأخذ نقودًا. صوّر المكان، وأرجع الطرد كما هو، وصوّره عند التاجر.', 'Take no cash. Photograph the place, return the parcel as it is, and photograph it at the seller.'),
          },
        ])}
      </PracticeFrame>
    );
  }
  return (
    <PracticeFrame
      step={STEPS}
      steps={STEPS}
      title={L('أحسنت، أنت جاهز', 'Well done, you’re ready')}
      text={L('إن احتجت شيئًا أثناء العمل، افتح «المساعدة». تجد هذا التدريب هناك أيضًا.', 'If you need anything while working, open “Help”. This practice is there too.')}
      footer={
        <>
          {error ? <Txt tone="danger">{errorMessage(lang, error)}</Txt> : null}
          <Button variant="accent" large icon="check" title={L('أنهيت التدريب', 'Finish practice')} onPress={finish} busy={busy} />
        </>
      }
    >
      <Card style={{ alignItems: 'center' }}>
        <Icon name="star" size={48} color={colors.brand} />
        <Txt style={{ textAlign: 'center' }}>{L('صوّر، عُدّ النقود، ولا تترك الطرد وحده.', 'Photograph, count the cash, never leave a parcel alone.')}</Txt>
      </Card>
    </PracticeFrame>
  );
}
