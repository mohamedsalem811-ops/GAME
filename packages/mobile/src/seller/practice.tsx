import { useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { Button, Card, Chip, Icon, Money, RoadLine, Row, StatusBadge, Txt, useTheme } from '../ds';
import { radii, space } from '../ds/tokens';
import { useAuth } from '../auth';
import { useL } from '../i18n';
import { PracticeFrame, PracticeLine } from '../practice-frame';
import { prefKey, writePref } from '../prefs';

const PRICE = 85;
const FEE = 15;

/** The shop's first order, played on the phone: nothing is sent, no driver, no money. */
export function SellerPracticeScreen() {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const { user } = useAuth();
  const [step, setStep] = useState(1);
  const [pasted, setPasted] = useState(false);
  const [pay, setPay] = useState<'cash' | 'transfer' | null>(null);
  const [onWay, setOnWay] = useState(false);
  const next = () => setStep((s) => s + 1);
  const footer = (title: string, onPress: () => void, disabled = false) => <Button variant="accent" large icon="forward" title={title} onPress={onPress} disabled={disabled} />;

  if (step === 1) {
    return (
      <PracticeFrame
        step={1}
        steps={5}
        title={L('زبونك أرسل لك هذه الرسالة', 'Your customer sent you this')}
        text={L('انسخها كما هي. وصّلي يقرأ الرقم والسعر والمكان منها.', 'Copy it as it is. Wasly reads the number, price and place from it.')}
        footer={pasted ? footer(L('التالي', 'Next'), next) : <Button variant="accent" large icon="paste" title={L('الصق الرسالة', 'Paste the message')} onPress={() => setPasted(true)} />}
      >
        <View style={{ backgroundColor: colors.successSoft, borderRadius: radii.lg, padding: space.lg }}>
          <Txt>{L('السلام عليكم، نبي الفستان الأسود بـ 85 دينار. أنا سارة، رقمي 0910000000، قرجي قرب جامع القدس.', 'Hi, I want the black dress for 85 dinars. I’m Sara, my number is 0910000000, Gargaresh near Al-Quds mosque.')}</Txt>
        </View>
        {pasted ? (
          <Card>
            <StatusBadge tone="done" label={L('قرأناها. راجعها بعينك', 'Read. Check it yourself')} />
            <PracticeLine label={L('الاسم', 'Name')} value={L('سارة', 'Sara')} />
            <PracticeLine label={L('الهاتف', 'Phone')} value="0910000000" ltr />
            <PracticeLine label={L('السعر', 'Price')} value={L(`${PRICE} د.ل`, `LYD ${PRICE}`)} />
            <PracticeLine label={L('معلم', 'Landmark')} value={L('جامع القدس', 'Al-Quds mosque')} />
          </Card>
        ) : null}
      </PracticeFrame>
    );
  }
  if (step === 2) {
    return (
      <PracticeFrame
        step={2}
        steps={5}
        title={L('كيف يدفع الزبون؟', 'How does the customer pay?')}
        text={L('اختر في كل طلب. جرّب الآن.', 'You choose on every order. Try it now.')}
        footer={footer(L('التالي', 'Next'), next, !pay)}
      >
        <Row style={{ flexWrap: 'wrap' }} accessibilityRole="radiogroup">
          <Chip label={L('نقدًا عند الاستلام', 'Cash on delivery')} selected={pay === 'cash'} onPress={() => setPay('cash')} />
          <Chip label={L('تحويل مصرفي', 'Bank transfer')} selected={pay === 'transfer'} onPress={() => setPay('transfer')} />
        </Row>
        {pay ? (
          <Txt>
            {pay === 'cash'
              ? L('السائق يجمع النقود من الزبون، ويدخل سعر بضاعتك رصيدك بعد التسليم.', 'The driver collects the cash, and your price joins your balance after delivery.')
              : L('الزبون يحوّل لحساب وصّلي، ونؤكد وصول المبلغ قبل تسليم الطرد.', 'The customer pays Wasly’s account, and we confirm the money before handover.')}
          </Txt>
        ) : null}
      </PracticeFrame>
    );
  }
  if (step === 3) {
    return (
      <PracticeFrame
        step={3}
        steps={5}
        title={L('السعر واضح قبل أن تطلب', 'The price is clear before you order')}
        text={L('سعر التوصيل يظهر أسفل الشاشة دائمًا. الأرقام هنا مثال فقط.', 'The delivery price is always at the bottom of the screen. These numbers are only an example.')}
        footer={<Button variant="accent" large icon="check" title={L('اطلب سائقًا', 'Get a driver')} onPress={next} />}
      >
        <Card>
          <PracticeLine label={L('سعر البضاعة', 'Goods')} value={L(`${PRICE} د.ل`, `LYD ${PRICE}`)} />
          <PracticeLine label={L('التوصيل (على الزبون)', 'Delivery (customer pays)')} value={L(`${FEE} د.ل`, `LYD ${FEE}`)} />
          <PracticeLine label={L('يدفع الزبون', 'The customer pays')} value={L(`${PRICE + FEE} د.ل`, `LYD ${PRICE + FEE}`)} />
          <PracticeLine label={L('يصلك أنت', 'You get')} value={L(`${PRICE} د.ل`, `LYD ${PRICE}`)} />
        </Card>
      </PracticeFrame>
    );
  }
  if (step === 4) {
    return (
      <PracticeFrame
        step={4}
        steps={5}
        title={onWay ? L('السائق في الطريق إلى الزبون', 'The driver is on the way to the customer') : L('السائق قادم إليك', 'The driver is coming to you')}
        text={
          onWay
            ? L('الزبون يتابعه على الخريطة من رابط يصله في رسالة، بلا تطبيق.', 'The customer follows on a map from a link we text them. No app needed.')
            : L('جهّز الطرد مغلقًا. السائق يصوّره أمامك عند الاستلام.', 'Have the parcel packed and closed. The driver photographs it in front of you.')
        }
        footer={onWay ? footer(L('التالي', 'Next'), next) : <Button variant="accent" large icon="parcel" title={L('سلّمت الطرد للسائق', 'I gave the driver the parcel')} onPress={() => setOnWay(true)} />}
      >
        <View style={{ backgroundColor: colors.hero, borderRadius: radii.xl, padding: space.xl }}>
          <RoadLine
            onHero
            progress={onWay ? 0.75 : 0.25}
            stops={[L('المتجر', 'Shop'), L('الطريق', 'Road'), L('الزبون', 'Customer')]}
            label={onWay ? L('في الطريق إلى الزبون', 'On the way to the customer') : L('في الطريق إلى المتجر', 'On the way to the shop')}
          />
        </View>
      </PracticeFrame>
    );
  }
  return (
    <PracticeFrame
      step={5}
      steps={5}
      title={L('وصل الطلب، وفلوسك في رصيدك', 'Delivered, and the money is in your balance')}
      text={L('في الطلب الحقيقي ترى رصيدك في الصفحة الرئيسية، وتسحبه من «رصيدي».', 'On a real order your balance is on the home screen, and you withdraw it under “My balance”.')}
      footer={
        <>
          <Button
            variant="accent"
            large
            icon="plus"
            title={L('أنشئ طلبي الحقيقي الأول', 'Make my first real order')}
            onPress={() => {
              writePref(prefKey('guide_closed', user?.id), '1');
              router.replace('/orders/new' as never);
            }}
          />
          <Button
            variant="ghost"
            title={L('لاحقًا', 'Later')}
            onPress={() => {
              writePref(prefKey('guide_closed', user?.id), '1');
              router.dismissTo('/home' as never);
            }}
          />
        </>
      }
    >
      <Card style={{ alignItems: 'center' }}>
        <Icon name="wallet" size={40} color={colors.brand} />
        <Txt variant="label" tone="muted">{L('رصيد تجريبي', 'Practice balance')}</Txt>
        <Money amount={PRICE} lang={lang} variant="display" />
      </Card>
      <Txt variant="small" tone="muted">{L('تجد هذا التدريب في «المساعدة» متى أردت.', 'You can find this practice under “Help” any time.')}</Txt>
    </PracticeFrame>
  );
}
