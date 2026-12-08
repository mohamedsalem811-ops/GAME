import { useEffect, useState } from 'react';
import { Linking, RefreshControl, Share, View } from 'react-native';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { errorMessage, FREE_CANCEL_STATUSES, PAID_CANCEL_STATUSES, toLyd } from '@wasly/shared';
import { Button, Card, Divider, Money, ParcelIcon, Row, Screen, StatusBadge, TopBar, Txt, useTheme } from '../ds';
import { radii, space } from '../ds/tokens';
import { useL } from '../i18n';
import { pinLink, useLoad, useSellerApi } from './data';
import { eventText, failReasonText, sizeLabel, statusText, vehicleLabel, zoneName } from './labels';
import { PhotoStrip, PhotoViewer } from '../photos';
import type { PhotoView } from '@wasly/shared';

export function SellerOrderScreen({ id }: { id: string }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const sellerApi = useSellerApi();
  const order = useLoad(() => sellerApi.order(id), [id]);
  // While the order is moving, check for news every few seconds (push notifications come later).
  const live = order.data && ['pending', 'assigned', 'picked_up', 'failed'].includes(order.data.status);
  const reload = order.reload;
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => reload(true), 8000);
    return () => clearInterval(t);
  }, [live, reload]);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [viewing, setViewing] = useState<PhotoView | null>(null);

  const o = order.data;
  if (!o) {
    return (
      <Screen>
        <TopBar title={L('الطلب', 'Order')} home="/home" />
        {order.error ? <Txt tone="danger">{errorMessage(lang, order.error)}</Txt> : <Txt tone="muted">{L('جارٍ التحميل…', 'Loading…')}</Txt>}
      </Screen>
    );
  }

  const st = statusText(o.status, L);
  const link = o.status === 'awaiting_location' && o.locationToken ? pinLink(o.locationToken) : null;
  const canCancel = FREE_CANCEL_STATUSES.includes(o.status) || PAID_CANCEL_STATUSES.includes(o.status);
  const paidCancel = PAID_CANCEL_STATUSES.includes(o.status);
  const message = link
    ? L(`مرحبًا ${o.recipient.name}، حدّد موقعك ليصلك طلبك: ${link}`, `Hi ${o.recipient.name}, drop your pin so we can deliver your order: ${link}`)
    : '';

  async function cancel() {
    setBusy(true);
    setError(null);
    try {
      order.setData(await sellerApi.cancel(id));
      setConfirmCancel(false);
    } catch (e) {
      setError((e as { code?: string }).code ?? 'network');
    } finally {
      setBusy(false);
    }
  }

  const place = [zoneName(o.drop.zone, lang) || o.drop.area, o.drop.landmark].filter(Boolean).join('، ');
  const q = o.quote;

  return (
    <Screen refreshControl={<RefreshControl refreshing={order.loading} onRefresh={order.reload} tintColor={colors.brand} />}>
      <TopBar title={o.code} home="/home" />

      <View style={{ backgroundColor: o.status === 'failed' ? colors.dangerSoft : colors.hero, borderRadius: radii.xl, padding: space.xl, gap: space.md }}>
        <StatusBadge tone={st.tone} label={st.short} />
        <Txt variant="title" tone={o.status === 'failed' ? 'default' : 'onHero'} accessibilityLiveRegion="polite">
          {st.long}
        </Txt>
        {o.status === 'pending' ? (
          <Txt tone="onHeroMuted">{L('نبحث عن سائق قريب. سنخبرك حين يقبل.', 'We’re finding a driver near you and will tell you when one accepts.')}</Txt>
        ) : null}
        {o.status === 'failed' && o.failReason ? <Txt tone="muted">{failReasonText(o.failReason, L)}</Txt> : null}
        {o.status === 'delivered' && o.cashCollected ? (
          <Txt tone="onHeroMuted">{L(`جمع السائق ${toLyd(o.cashCollected)} د.ل`, `The driver collected LYD ${toLyd(o.cashCollected)}`)}</Txt>
        ) : null}
      </View>

      {o.deliveryCode ? (
        <Card style={{ borderColor: colors.accent, borderWidth: 2 }}>
          <Txt variant="label" tone="muted">
            {L('رمز الاستلام', 'Delivery code')}
          </Txt>
          <Txt variant="display" selectable style={{ writingDirection: 'ltr', letterSpacing: 8 }}>
            {o.deliveryCode}
          </Txt>
          <Txt variant="small" tone="muted">
            {L('طلب ثمين: أرسل الرمز إلى الزبون. السائق لا يسلّم الطرد إلا بعد أن يسمعه منه.', 'A valuable order: send this code to the customer. The driver hands over the parcel only after hearing it from them.')}
          </Txt>
          <Button
            variant="secondary"
            icon="share"
            title={L('أرسل الرمز للزبون', 'Send the code to the customer')}
            onPress={() =>
              Share.share({ message: L(`رمز استلام طلبك ${o.code} هو ${o.deliveryCode}. أعطه للسائق عند الاستلام فقط.`, `Your delivery code for ${o.code} is ${o.deliveryCode}. Give it to the driver only when you receive the parcel.`) }).catch(() => undefined)
            }
          />
        </Card>
      ) : null}

      {o.driver && ['assigned', 'picked_up', 'failed'].includes(o.status) ? (
        <Card>
          <Txt variant="label" tone="muted">
            {L('السائق', 'Your driver')}
          </Txt>
          <Row style={{ justifyContent: 'space-between' }}>
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong">{o.driver.name ?? L('سائق وصّلي', 'Wasly driver')}</Txt>
              <Txt variant="small" tone="muted">
                {[o.driver.vehicleType ? vehicleLabel(o.driver.vehicleType, L) : null, o.driver.vehicleModel, o.driver.plate].filter(Boolean).join(' · ')}
              </Txt>
            </View>
            <Button variant="secondary" icon="phone" title={L('اتصل', 'Call')} onPress={() => Linking.openURL(`tel:${o.driver!.phone}`).catch(() => undefined)} />
          </Row>
        </Card>
      ) : null}

      {link ? (
        <Card style={{ borderColor: colors.accent, borderWidth: 2 }}>
          <Txt variant="bodyStrong">{L(`أرسل هذا الرابط إلى ${o.recipient.name}`, `Send this link to ${o.recipient.name}`)}</Txt>
          <Txt variant="small" tone="muted">
            {L('يفتحه ويضع دبوسًا على مكانه. بعدها نحسب السعر النهائي ونبدأ البحث عن سائق.', 'They open it and drop a pin. Then we fix the price and start looking for a driver.')}
          </Txt>
          <Txt selectable style={{ writingDirection: 'ltr' }}>
            {link}
          </Txt>
          <Button variant="accent" icon="share" title={L('أرسل الرابط', 'Send the link')} onPress={() => Share.share({ message }).catch(() => undefined)} />
          <Button
            variant="secondary"
            icon="chat"
            title={L('أرسل عبر واتساب', 'Send on WhatsApp')}
            onPress={() =>
              Linking.openURL(`https://wa.me/${o.recipient.phone.replace(/^\+/, '')}?text=${encodeURIComponent(message)}`).catch(() => undefined)
            }
          />
          <Button
            variant="ghost"
            icon={copied ? 'check' : 'paste'}
            title={copied ? L('نُسخ', 'Copied') : L('انسخ الرابط', 'Copy the link')}
            onPress={async () => {
              await Clipboard.setStringAsync(link).catch(() => undefined);
              setCopied(true);
            }}
          />
        </Card>
      ) : null}

      <Card>
        <Txt variant="label" tone="muted">
          {L('الزبون', 'Customer')}
        </Txt>
        <Row style={{ justifyContent: 'space-between' }}>
          <View style={{ flex: 1 }}>
            <Txt variant="bodyStrong">{o.recipient.name}</Txt>
            <Txt style={{ writingDirection: 'ltr', textAlign: lang === 'ar' ? 'right' : 'left' }}>{o.recipient.phone}</Txt>
          </View>
          <Button variant="ghost" icon="phone" title={L('اتصل', 'Call')} onPress={() => Linking.openURL(`tel:${o.recipient.phone}`).catch(() => undefined)} />
        </Row>
        {place ? <Txt variant="small" tone="muted">{place}</Txt> : null}
        <StatusBadge
          tone={o.drop.locationShared || o.drop.lat ? 'done' : 'waiting'}
          label={o.drop.locationShared || o.drop.lat ? L('الموقع على الخريطة', 'Pin on the map') : L('بلا دبوس، المعلم فقط', 'No pin, landmark only')}
        />
      </Card>

      <Card>
        <Row>
          <ParcelIcon size={o.parcel.size} px={36} color={colors.brand} fill={colors.brandSoft} />
          <View style={{ flex: 1 }}>
            <Txt variant="bodyStrong">
              {sizeLabel(o.parcel.size, L)} · {L(`${o.parcel.pieces} قطعة`, `${o.parcel.pieces} pc`)}
            </Txt>
            <Txt variant="small" tone="muted">
              {vehicleLabel(o.vehicle, L)}
              {o.parcel.weightKg ? ` · ${o.parcel.weightKg} ${L('كغ', 'kg')}` : ''}
            </Txt>
          </View>
        </Row>
        <PhotoStrip photos={o.photos} onOpen={setViewing} />
        {o.notes ? <Txt variant="small" tone="muted">{o.notes}</Txt> : null}
      </Card>
      <PhotoViewer photo={viewing} onClose={() => setViewing(null)} />

      {q ? (
        <Card>
          <Line label={L('ثمن البضاعة', 'Goods')} amount={toLyd(o.goodsAmount)} />
          <Line label={L('التوصيل', 'Delivery')} amount={toLyd(q.delivery)} note={o.feePayer === 'recipient' ? L('يدفعه الزبون', 'customer pays') : L('تدفعه أنت', 'you pay')} />
          {q.codFee ? <Line label={L('رسوم التحصيل', 'Cash-collection fee')} amount={toLyd(q.codFee)} /> : null}
          <Line label={L('يجمع السائق', 'Driver collects')} amount={toLyd(q.driverCollects)} />
          <Divider />
          <Row style={{ justifyContent: 'space-between' }}>
            <Txt variant="bodyStrong">{L('يصلك', 'You receive')}</Txt>
            <Money amount={toLyd(q.sellerReceives)} lang={lang} variant="heading" tone="brand" />
          </Row>
        </Card>
      ) : (
        <Card>
          <Txt tone="muted">{L('نحسب السعر بعد أن يحدد الزبون موقعه.', 'We set the price once the customer drops their pin.')}</Txt>
        </Card>
      )}

      {o.events?.length ? (
        <Card>
          <Txt variant="label" tone="muted">
            {L('ما حدث', 'What happened')}
          </Txt>
          {o.events.map((e, n) => (
            <Row key={n} style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
              <Txt style={{ flex: 1 }}>{eventText(e, L)}</Txt>
              <Txt variant="small" tone="muted" style={{ writingDirection: 'ltr' }}>
                {new Date(e.at).toLocaleTimeString(lang === 'ar' ? 'ar-LY' : 'en-GB', { hour: '2-digit', minute: '2-digit' })}
              </Txt>
            </Row>
          ))}
        </Card>
      ) : null}

      {o.status === 'cancelled' && o.cancellationFee > 0 ? (
        <Txt tone="muted">{L(`رسوم الإلغاء: ${toLyd(o.cancellationFee)} د.ل`, `Cancellation fee: LYD ${toLyd(o.cancellationFee)}`)}</Txt>
      ) : null}

      {canCancel ? (
        confirmCancel ? (
          <Card style={{ borderColor: colors.danger }}>
            <Txt variant="bodyStrong">{L('إلغاء هذا الطلب؟', 'Cancel this order?')}</Txt>
            <Txt variant="small" tone="muted">
              {paidCancel
                ? L('السائق في الطريق إليك، لذلك تُخصم رسوم الإلغاء.', 'A driver is on the way to you, so the cancellation fee applies.')
                : L('مجاني، لم يقبله سائق بعد.', 'Free: no driver has accepted it yet.')}
            </Txt>
            {error ? <Txt tone="danger">{errorMessage(lang, error)}</Txt> : null}
            <Row>
              <View style={{ flex: 1 }}>
                <Button variant="danger" title={L('نعم، ألغِه', 'Yes, cancel')} onPress={cancel} busy={busy} />
              </View>
              <View style={{ flex: 1 }}>
                <Button variant="secondary" title={L('لا', 'No')} onPress={() => setConfirmCancel(false)} />
              </View>
            </Row>
          </Card>
        ) : (
          <Button
            variant="ghost"
            icon="close"
            title={L('ألغِ الطلب', 'Cancel the order')}
            hint={paidCancel ? L('تُخصم رسوم الإلغاء', 'The cancellation fee applies') : L('مجاني قبل أن يقبله سائق', 'Free until a driver accepts')}
            onPress={() => setConfirmCancel(true)}
          />
        )
      ) : null}

      <Button variant="ghost" icon="home" title={L('رجوع إلى اليوم', 'Back to today')} onPress={() => router.dismissTo('/home' as never)} />
    </Screen>
  );
}

function Line({ label, amount, note }: { label: string; amount: number; note?: string }) {
  const { lang } = useL();
  return (
    <Row style={{ justifyContent: 'space-between' }}>
      <Txt tone="muted">
        {label}
        {note ? ` · ${note}` : ''}
      </Txt>
      <Money amount={amount} lang={lang} variant="bodyStrong" />
    </Row>
  );
}
