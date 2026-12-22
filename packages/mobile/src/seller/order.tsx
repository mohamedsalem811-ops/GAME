import { useEffect, useState } from 'react';
import { Linking, RefreshControl, Share, View } from 'react-native';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { errorMessage, FREE_CANCEL_STATUSES, HANDLING_LABELS, PAID_CANCEL_STATUSES, toLyd, tripoliClock, windowLabel } from '@wasly/shared';
import { Button, Card, Divider, Field, Money, ParcelIcon, RoadLine, Row, Screen, StatusBadge, TopBar, Txt, useTheme } from '../ds';
import { radii, space } from '../ds/tokens';
import { useL } from '../i18n';
import { pinLink, trackLink, useLoad, useSellerApi } from './data';
import { canShareFiles, sharePicture } from '../share-picture';
import { RateDriverCard } from './rate-driver';
import { eventText, failReasonText, sizeLabel, statusText, vehicleLabel, zoneName } from './labels';
import { PhotoStrip, PhotoViewer } from '../photos';
import { MapPin, PinMap } from '../pin-map';
import type { PhotoView, SellerLiveView } from '@wasly/shared';
import { VoicePlayer } from '../voice';

export function SellerOrderScreen({ id }: { id: string }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const sellerApi = useSellerApi();
  const order = useLoad(() => sellerApi.order(id), [id]);
  // While the order is moving, check for news every few seconds, in case a notification is missed.
  const live = order.data && ['pending', 'assigned', 'picked_up', 'failed'].includes(order.data.status);
  const reload = order.reload;
  useEffect(() => {
    if (!live) return;
    const t = setInterval(() => reload(true), 8000);
    return () => clearInterval(t);
  }, [live, reload]);
  // While a driver has it: where they are, every few seconds.
  const moving = order.data && ['assigned', 'picked_up'].includes(order.data.status);
  const [where, setWhere] = useState<SellerLiveView | null>(null);
  useEffect(() => {
    if (!moving) {
      setWhere(null);
      return;
    }
    let stop = false;
    const tick = () =>
      sellerApi
        .live(id)
        .then((w) => !stop && setWhere(w))
        .catch(() => undefined);
    tick();
    const t = setInterval(tick, 5000);
    return () => {
      stop = true;
      clearInterval(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moving, id]);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [viewing, setViewing] = useState<PhotoView | null>(null);
  const [reporting, setReporting] = useState(false);
  const [problem, setProblem] = useState('');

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
  const cancelFee = o.cancelFeeNow ?? null;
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

  async function keptSome(accept: boolean) {
    setBusy(true);
    setError(null);
    try {
      const r = await sellerApi.keptSome(id, accept ? { accept } : { accept, note: problem.trim() || undefined });
      if (r.ticket) router.push(`/support/${r.ticket.id}` as never);
      else order.reload(true);
    } catch (e) {
      setError((e as { code?: string }).code ?? 'network');
    } finally {
      setBusy(false);
    }
  }

  async function returnCheck(ok: boolean) {
    setBusy(true);
    setError(null);
    try {
      const r = await sellerApi.returnCheck(id, ok ? { ok } : { ok, text: problem.trim() });
      if (r.ticket) router.push(`/support/${r.ticket.id}` as never);
      else order.reload(true);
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
        {o.window && ['awaiting_location', 'pending', 'assigned', 'picked_up'].includes(o.status) ? (
          <Txt variant="bodyStrong" tone="onHero">
            {`⏰ ${windowLabel(o.window, lang)}`}
            {o.status === 'pending' && o.readyFrom
              ? L(` · جهّزه قبل ${tripoliClock(o.readyFrom)}`, ` · have it ready by ${tripoliClock(o.readyFrom)}`)
              : ''}
          </Txt>
        ) : null}
        {o.status === 'pending' && o.readyFrom && !o.window ? (
          <Txt tone="onHeroMuted">
            {L(
              `مجدول: نبحث عن سائق قبل الفتح بدقائق (${new Date(o.readyFrom).toLocaleString('ar-LY', { timeZone: 'Africa/Tripoli', weekday: 'long', hour: 'numeric', minute: '2-digit' })}).`,
              `Scheduled: we look for a driver a few minutes before you open (${new Date(o.readyFrom).toLocaleString('en-GB', { timeZone: 'Africa/Tripoli', weekday: 'long', hour: 'numeric', minute: '2-digit' })}).`,
            )}
          </Txt>
        ) : o.status === 'pending' ? (
          <Txt tone="onHeroMuted">{L('نبحث عن سائق قريب. سنخبرك حين يقبل.', 'We’re finding a driver near you and will tell you when one accepts.')}</Txt>
        ) : null}
        {o.handling?.length ? (
          <Txt tone={o.status === 'failed' ? 'default' : 'onHeroMuted'}>{o.handling.map((h) => `${HANDLING_LABELS[h].icon} ${HANDLING_LABELS[h][lang]}`).join(' · ')}</Txt>
        ) : null}
        {where && (where.stage === 'to_pickup' || where.stage === 'on_the_way' || where.stage === 'arrived') ? (
          <>
            <RoadLine
              onHero
              progress={where.progress}
              vehicle={o.vehicle === 'motorbike' ? 'scooter' : 'car'}
              stops={[L('متجرك', 'Your shop'), L('في الطريق', 'On the way'), o.recipient.name]}
              label={L('مكان الطلب على الطريق', 'Where the order is on the way')}
            />
            <Txt tone="onHeroMuted">{liveText(where, L)}</Txt>
          </>
        ) : null}
        {o.status === 'failed' && o.failReason ? <Txt tone="muted">{failReasonText(o.failReason, L)}</Txt> : null}
        {o.status === 'delivered' && o.cashCollected ? (
          <Txt tone="onHeroMuted">{L(`جمع السائق ${toLyd(o.cashCollected)} د.ل`, `The driver collected LYD ${toLyd(o.cashCollected)}`)}</Txt>
        ) : null}
      </View>

      {['pending', 'assigned', 'picked_up'].includes(o.status) ? (
        <PinMap
          pins={[
            { lat: o.pickup.lat, lng: o.pickup.lng, kind: 'pickup', label: L('متجرك', 'Your shop') },
            ...(o.drop.lat != null && o.drop.lng != null ? [{ lat: o.drop.lat, lng: o.drop.lng, kind: 'drop', label: o.recipient.name } as MapPin] : []),
            ...(where?.driverAt ? [{ lat: where.driverAt.lat, lng: where.driverAt.lng, kind: 'driver', label: L('السائق', 'Your driver') } as MapPin] : []),
          ]}
        />
      ) : null}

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
          <Button
            variant={where?.unread ? 'accent' : 'secondary'}
            icon="chat"
            title={where?.unread ? L(`راسل السائق · ${where.unread} جديدة`, `Message the driver · ${where.unread} new`) : L('راسل السائق', 'Message the driver')}
            onPress={() => router.push(`/orders/${o.id}/chat` as never)}
          />
        </Card>
      ) : null}

      {o.trackToken && ['pending', 'assigned', 'picked_up'].includes(o.status) ? (
        <Card>
          <Txt variant="bodyStrong">{L('رابط التتبع', 'Tracking link')}</Txt>
          <Txt variant="small" tone="muted">
            {o.status === 'picked_up'
              ? L(`أرسلناه إلى ${o.recipient.name} برسالة نصية عند الاستلام. يرى فيه السائق على الخريطة ووقت الوصول.`, `We texted it to ${o.recipient.name} at pickup. They see the driver on the map and the arrival time.`)
              : L(`يتابع فيه ${o.recipient.name} الطلب على الخريطة. نرسله له برسالة نصية حين يستلم السائق الطرد.`, `${o.recipient.name} follows the order on a map there. We text it to them when the driver picks the parcel up.`)}
          </Txt>
          <Row>
            <View style={{ flex: 1 }}>
              <Button
                variant="secondary"
                icon="share"
                title={L('أرسله', 'Share')}
                onPress={() =>
                  Share.share({ message: L(`تابع طلبك ${o.code}: ${trackLink(o.trackToken!)}`, `Follow your order ${o.code}: ${trackLink(o.trackToken!)}`) }).catch(() => undefined)
                }
              />
            </View>
            <View style={{ flex: 1 }}>
              <Button variant="ghost" icon="pin" title={L('افتح الخريطة', 'Open the map')} onPress={() => Linking.openURL(trackLink(o.trackToken!)).catch(() => undefined)} />
            </View>
          </Row>
        </Card>
      ) : null}

      {link ? (
        <Card style={{ borderColor: colors.accent, borderWidth: 2 }}>
          <Txt variant="bodyStrong">{L(`أرسل هذا الرابط إلى ${o.recipient.name}`, `Send this link to ${o.recipient.name}`)}</Txt>
          <Txt variant="small" tone="muted">
            {o.quote
              ? L('يفتحه ويؤكد أنه جاهز للاستلام، أو يضع دبوسًا على مكانه. بعدها نبدأ البحث عن سائق.', 'They open it and confirm they are ready, or drop a pin. Then we start looking for a driver.')
              : L('يفتحه ويضع دبوسًا على مكانه. بعدها نحسب السعر النهائي ونبدأ البحث عن سائق.', 'They open it and drop a pin. Then we fix the price and start looking for a driver.')}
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
        {o.noteVoice ? <VoicePlayer voice={o.noteVoice} /> : null}
      </Card>
      <PhotoViewer photo={viewing} onClose={() => setViewing(null)} />

      {q ? (
        <Card>
          <Line label={L('ثمن البضاعة', 'Goods')} amount={toLyd(o.goodsAmount)} />
          <Line label={L('التوصيل', 'Delivery')} amount={toLyd(q.delivery)} note={o.feePayer === 'recipient' ? L('يدفعه الزبون', 'customer pays') : L('تدفعه أنت', 'you pay')} />
          {q.codFee ? <Line label={L('رسوم التحصيل', 'Cash-collection fee')} amount={toLyd(q.codFee)} /> : null}
          {o.tryAtDoor?.fee ? (
            <Line label={L(`انتظار القياس (${o.tryAtDoor.minutes} د)`, `Try-on wait (${o.tryAtDoor.minutes} min)`)} amount={toLyd(o.tryAtDoor.fee)} note={L('يُخصم إن بدأ القياس', 'charged if trying on starts')} />
          ) : null}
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

      {o.tryAtDoor?.outcome === 'kept_some' && !o.tryAtDoor.answer && q ? (
        <Card style={{ borderColor: colors.accent, borderWidth: 2 }}>
          <Txt variant="bodyStrong">{L('الزبون أخذ جزءًا من الطلب', 'The customer kept part of the order')}</Txt>
          <Txt>
            {L(
              `دفع ${toLyd(q.recipientPays)} د.ل، وترجع لك ${o.tryAtDoor.piecesBack ?? 1} قطعة. يصلك ${toLyd(q.sellerReceives)} د.ل.`,
              `They paid LYD ${toLyd(q.recipientPays)} and ${o.tryAtDoor.piecesBack ?? 1} piece(s) come back to you. You get LYD ${toLyd(q.sellerReceives)}.`,
            )}
          </Txt>
          <Txt variant="small" tone="muted">{L('صور القطع الراجعة في الأسفل. إن لم يكن المبلغ صحيحًا أخبرنا.', 'Photos of the returned pieces are below. Tell us if the amount is wrong.')}</Txt>
          {reporting ? (
            <>
              <Field label={L('ما الخطأ؟', 'What is wrong?')} value={problem} onChangeText={setProblem} multiline maxLength={1000} />
              <Row>
                <View style={{ flex: 1 }}>
                  <Button variant="danger" title={L('أرسل للدعم', 'Send to support')} onPress={() => keptSome(false)} busy={busy} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button variant="secondary" title={L('رجوع', 'Back')} onPress={() => setReporting(false)} />
                </View>
              </Row>
            </>
          ) : (
            <Row>
              <View style={{ flex: 1 }}>
                <Button title={L('المبلغ صحيح', 'Amount is right')} icon="check" onPress={() => keptSome(true)} busy={busy} />
              </View>
              <View style={{ flex: 1 }}>
                <Button variant="secondary" title={L('فيه خطأ', 'Something is wrong')} onPress={() => setReporting(true)} />
              </View>
            </Row>
          )}
        </Card>
      ) : null}

      {o.status === 'returned' && !o.returnConfirmedAt && !o.returnDisputedAt ? (
        <Card style={{ borderColor: colors.accent, borderWidth: 2 }}>
          <Txt variant="bodyStrong">{L('هل وصلك الطرد كما أرسلته؟', 'Did the parcel come back as you sent it?')}</Txt>
          <Txt variant="small" tone="muted">{L('أكّد حين تستلمه من السائق، أو أخبرنا إن كان فيه نقص أو تلف.', 'Confirm once the driver hands it to you, or tell us if something is missing or damaged.')}</Txt>
          {reporting ? (
            <>
              <Field label={L('ما المشكلة؟', 'What is wrong?')} value={problem} onChangeText={setProblem} multiline maxLength={1000} />
              <Row>
                <View style={{ flex: 1 }}>
                  <Button variant="danger" title={L('أرسل للدعم', 'Send to support')} onPress={() => returnCheck(false)} busy={busy} disabled={problem.trim().length < 3} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button variant="secondary" title={L('رجوع', 'Back')} onPress={() => setReporting(false)} />
                </View>
              </Row>
            </>
          ) : (
            <Row>
              <View style={{ flex: 1 }}>
                <Button title={L('نعم، وصلني', 'Yes, I have it')} onPress={() => returnCheck(true)} busy={busy} />
              </View>
              <View style={{ flex: 1 }}>
                <Button variant="secondary" title={L('فيه مشكلة', 'Something is wrong')} onPress={() => setReporting(true)} />
              </View>
            </Row>
          )}
          {error ? <Txt tone="danger">{errorMessage(lang, error)}</Txt> : null}
        </Card>
      ) : null}
      {o.returnConfirmedAt ? <Txt tone="muted">{L('أكّدت استلام الطرد المُرجَع.', 'You confirmed you got the parcel back.')}</Txt> : null}
      {o.returnDisputedAt ? <Txt tone="muted">{L('أبلغت عن مشكلة في الطرد المُرجَع؛ الدعم يتابعها.', 'You reported a problem with the returned parcel; support is on it.')}</Txt> : null}

      {o.status === 'delivered' && o.trackToken ? (
        <Card>
          <Txt variant="heading">{L('أرسل للزبون بطاقة «وصل طلبك»', 'Send the customer a “Delivered” card')}</Txt>
          <Txt tone="muted">
            {L('رسالة شكر برابط، يظهر معه في واتساب صورة باسم متجرك ووقت التسليم.', 'A thank-you with a link; WhatsApp shows it as a picture with your shop’s name and the delivery time.')}
          </Txt>
          <Button
            variant="accent"
            icon="share"
            title={L('شارك البطاقة', 'Share the card')}
            onPress={() =>
              Share.share({
                message: L(
                  `وصل طلبك ${o.code} بالسلامة، شكرًا لثقتك بنا 🌟\n${trackLink(o.trackToken!)}`,
                  `Your order ${o.code} has arrived. Thank you for shopping with us 🌟\n${trackLink(o.trackToken!)}`,
                ),
              }).catch(() => undefined)
            }
          />
          {canShareFiles ? (
            <Button
              variant="secondary"
              icon="image"
              title={L('شاركها صورة للحالة', 'Share as a picture for Status')}
              onPress={() => sharePicture(`${trackLink(o.trackToken!)}/card?size=story`, L('بطاقة وصل طلبك', 'Delivered card')).catch(() => undefined)}
            />
          ) : null}
        </Card>
      ) : null}

      <RateDriverCard o={o} onDone={(next) => order.setData({ ...o, ...next })} />

      {o.status === 'cancelled' && o.cancellationFee > 0 ? (
        <Txt tone="muted">{L(`رسوم الإلغاء: ${toLyd(o.cancellationFee)} د.ل`, `Cancellation fee: LYD ${toLyd(o.cancellationFee)}`)}</Txt>
      ) : null}

      <Button
        variant="secondary"
        icon="repeat"
        title={L('أرسل له مرة أخرى', 'Send to them again')}
        hint={L('طلب جديد بنفس الزبون والمكان والطرد', 'A new order with the same customer, place and parcel')}
        onPress={() => router.push(`/orders/new?again=${o.id}` as never)}
      />

      <Button
        variant="ghost"
        icon="help"
        title={L('أبلغ عن مشكلة', 'Report a problem')}
        onPress={() => router.push(`/support/new?order=${o.id}&code=${encodeURIComponent(o.code)}` as never)}
      />

      {canCancel ? (
        confirmCancel ? (
          <Card style={{ borderColor: colors.danger }}>
            <Txt variant="bodyStrong">{L('إلغاء هذا الطلب؟', 'Cancel this order?')}</Txt>
            <Txt variant="small" tone="muted">
              {paidCancel
                ? cancelFee != null
                  ? L(`السائق في الطريق إليك، لذلك تُخصم رسوم إلغاء ${toLyd(cancelFee)} د.ل.`, `A driver is on the way to you, so a cancellation fee of LYD ${toLyd(cancelFee)} applies.`)
                  : L('السائق في الطريق إليك، لذلك تُخصم رسوم الإلغاء.', 'A driver is on the way to you, so the cancellation fee applies.')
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
            hint={
              paidCancel
                ? cancelFee != null
                  ? L(`رسوم الإلغاء ${toLyd(cancelFee)} د.ل`, `Cancellation fee LYD ${toLyd(cancelFee)}`)
                  : L('تُخصم رسوم الإلغاء', 'The cancellation fee applies')
                : L('مجاني قبل أن يقبله سائق', 'Free until a driver accepts')
            }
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

/** "The driver is 1.2 km from your shop, about 4 minutes away." */
function liveText(w: SellerLiveView, L: (ar: string, en: string) => string) {
  if (w.stage === 'arrived') return L('السائق عند الزبون الآن.', 'The driver is at the customer’s door.');
  if (w.metersLeft === null || w.etaMinutes === null) return L('ننتظر موقع السائق…', 'Waiting for the driver’s location…');
  const dist = w.metersLeft < 1000 ? L(`${Math.round(w.metersLeft / 10) * 10} م`, `${Math.round(w.metersLeft / 10) * 10} m`) : L(`${(w.metersLeft / 1000).toFixed(1)} كم`, `${(w.metersLeft / 1000).toFixed(1)} km`);
  return w.stage === 'to_pickup'
    ? L(`السائق على بعد ${dist} من متجرك، يصل خلال ${w.etaMinutes} د تقريبًا.`, `The driver is ${dist} from your shop, about ${w.etaMinutes} min away.`)
    : L(`باقي ${dist} على الزبون، يصل خلال ${w.etaMinutes} د تقريبًا.`, `${dist} to go, arriving in about ${w.etaMinutes} min.`);
}
