import { router } from 'expo-router';
import { View } from 'react-native';
import { Button, Card, Logo, MarkTile, Row, Screen, Txt, useTheme } from '../ds';
import { space } from '../ds/tokens';
import { useI18n } from '../i18n';
import { useL } from './copy';
import { protoStore } from './store';

const go = (href: string) => router.push(href as never);

/** Start page of the step 2 prototypes: sample data, no login. */
export function ProtoHub({ app }: { app: 'seller' | 'driver' }) {
  const { L } = useL();
  const { lang, setLanguage } = useI18n();
  const { dark, setPreference } = useTheme();
  const flows =
    app === 'seller'
      ? [
          { href: '/proto/seller', title: L('لوحة اليوم', 'Today board'), body: L('فلوسك، وما يحتاج قرارك، والطلبات في الطريق.', 'Your money, what needs you, orders on the move.') },
          { href: '/proto/seller/new', title: L('طلب جديد في شاشة واحدة', 'One-screen new order'), body: L('مع اللصق من المحادثة.', 'With paste from chat.') },
          { href: '/proto/seller/order/WS-4815', title: L('تعذّر التسليم', 'Failed attempt'), body: L('اختر: غدًا أو الإرجاع.', 'Choose: tomorrow or return.') },
        ]
      : [
          { href: '/proto/driver', title: L('الرئيسية وعدّاد الكاش', 'Home and cash meter'), body: L('متاح أو غير متاح، والكاش معك.', 'Online or not, the cash you hold.') },
          { href: '/proto/driver/offer', title: L('بطاقة العرض', 'Offer card'), body: L('اسحب للقبول.', 'Swipe to accept.') },
          { href: '/proto/driver/trip', title: L('خطوات التسليم', 'Delivery steps'), body: L('زر واحد لكل خطوة، وإثبات المحاولة.', 'One button per step, proof of attempt.') },
          { href: '/proto/driver/cash', title: L('تسليم الكاش', 'Cash hand-in'), body: L('رمز QR لأمين الصندوق.', 'QR code for the cashier.') },
        ];
  return (
    <Screen>
      <View style={{ alignItems: 'center', gap: space.md, paddingVertical: space.lg }}>
        <MarkTile size={88} variant={app} />
        <Logo size={44} />
        <Txt tone="muted" style={{ textAlign: 'center' }}>
          {L('نماذج الخطوة 2 ببيانات تجريبية. لا شيء هنا يُرسل فعلًا.', 'Step 2 prototypes with sample data. Nothing here is sent for real.')}
        </Txt>
      </View>
      {flows.map((f) => (
        <Card key={f.href} onPress={() => go(f.href)} label={f.title}>
          <Txt variant="heading">{f.title}</Txt>
          <Txt variant="small" tone="muted">
            {f.body}
          </Txt>
        </Card>
      ))}
      <Row>
        <View style={{ flex: 1 }}>
          <Button variant="secondary" icon="globe" title={lang === 'ar' ? 'English' : 'العربية'} onPress={() => setLanguage(lang === 'ar' ? 'en' : 'ar')} />
        </View>
        <View style={{ flex: 1 }}>
          <Button variant="secondary" icon={dark ? 'sun' : 'moon'} title={dark ? L('فاتح', 'Light') : L('داكن', 'Dark')} onPress={() => setPreference(dark ? 'light' : 'dark')} />
        </View>
      </Row>
      <Button variant="ghost" icon="repeat" title={L('أعد البيانات التجريبية', 'Reset sample data')} onPress={() => protoStore.reset()} />
    </Screen>
  );
}
