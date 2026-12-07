import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Image, Linking, Modal, Vibration, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import { DriverJobView, errorMessage, OfferView, toLyd } from '@wasly/shared';
import { Button, Card, Icon, Money, ParcelIcon, Row, Screen, StatusBadge, SwipeToConfirm, Txt, useTheme } from '../ds';
import { radii, space } from '../ds/tokens';
import { useAuth } from '../auth';
import { useL } from '../i18n';
import { sizeLabel, zoneName } from '../seller/labels';
import { setLocationSender, startTracking, stopTracking, TrackingResult } from './location';

interface Work {
  online: boolean;
  offer: OfferView | null;
  job: DriverJobView | null;
}

const POLL_MS = 4000;
const km = (m: number) => (m < 1000 ? `${Math.round(m / 50) * 50}` : (m / 1000).toFixed(1));

/**
 * Online and offline, offers and the order in hand. While online the app asks the
 * server every few seconds for an offer (push notifications replace this later).
 */
export function WorkPanel() {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const { request } = useAuth();
  const [work, setWork] = useState<Work | null>(null);
  const [busy, setBusy] = useState(false);
  const [tracking, setTracking] = useState<TrackingResult | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const lastOffer = useRef<string | null>(null);

  useEffect(() => {
    setLocationSender((p) => request('/driver/location', { method: 'POST', body: JSON.stringify(p) }));
    return () => setLocationSender(null);
  }, [request]);

  const load = useCallback(async () => {
    try {
      const w = await request<Work>('/driver/work');
      setWork(w);
      if (w.offer && w.offer.id !== lastOffer.current) {
        lastOffer.current = w.offer.id;
        Vibration.vibrate([0, 500, 250, 500, 250, 500]);
      }
    } catch {
      // Keep the last state; the next poll tries again.
    }
  }, [request]);

  // Poll while online and the app is open; also once on start.
  const online = work?.online ?? false;
  useEffect(() => {
    load();
    if (!online) return;
    let timer: ReturnType<typeof setInterval> | null = setInterval(load, POLL_MS);
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') {
        load();
        timer ??= setInterval(load, POLL_MS);
      } else if (timer) {
        clearInterval(timer);
        timer = null;
      }
    });
    return () => {
      if (timer) clearInterval(timer);
      sub.remove();
    };
  }, [online, load]);

  // Back online after the app was closed: start sending the location again.
  useEffect(() => {
    if (online && tracking === null) startTracking().then(setTracking);
  }, [online, tracking]);

  async function toggle(next: boolean) {
    setBusy(true);
    setNotice(null);
    try {
      if (next) {
        const t = await startTracking();
        setTracking(t);
        if (t === 'denied') {
          setNotice({ ok: false, text: L('اسمح لوصّلي بموقعك لتصلك الطلبات القريبة منك.', 'Allow Wasly to use your location to get orders near you.') });
          return;
        }
      } else {
        await stopTracking();
        setTracking(null);
      }
      await request('/driver/online', { method: 'PUT', body: JSON.stringify({ online: next }) });
      await load();
    } catch (e) {
      setNotice({ ok: false, text: errorMessage(lang, (e as { code?: string }).code ?? 'network') });
    } finally {
      setBusy(false);
    }
  }

  async function accept(offer: OfferView) {
    try {
      const job = await request<DriverJobView>(`/driver/offers/${offer.id}/accept`, { method: 'POST' });
      setWork((w) => (w ? { ...w, offer: null, job } : w));
      setNotice({ ok: true, text: L('الطلب لك. اذهب إلى الاستلام.', 'The order is yours. Head to the pickup.') });
    } catch (e) {
      setWork((w) => (w ? { ...w, offer: null } : w));
      setNotice({ ok: false, text: errorMessage(lang, (e as { code?: string }).code ?? 'network') });
    }
  }

  async function reject(offer: OfferView) {
    setWork((w) => (w ? { ...w, offer: null } : w));
    await request(`/driver/offers/${offer.id}/reject`, { method: 'POST' }).catch(() => undefined);
  }

  if (!work) return <Txt tone="muted">{L('جارٍ التحميل…', 'Loading…')}</Txt>;

  return (
    <>
      {work.job ? (
        <JobCard job={work.job} />
      ) : (
        <View style={{ backgroundColor: online ? colors.hero : colors.surfaceMuted, borderRadius: radii.xl, padding: space.xl, gap: space.md }}>
          <StatusBadge tone={online ? 'done' : 'waiting'} label={online ? L('متصل', 'Online') : L('غير متصل', 'Offline')} />
          <Txt variant="title" tone={online ? 'onHero' : 'default'} accessibilityLiveRegion="polite">
            {online ? L('ننتظر لك طلبًا قريبًا…', 'Looking for an order near you…') : L('لن تصلك طلبات الآن', 'You won’t get orders now')}
          </Txt>
          {online && tracking === 'foreground' ? (
            <Txt variant="small" tone="onHeroMuted">
              {L('أبقِ التطبيق مفتوحًا، أو اسمح بالموقع "طوال الوقت" من الإعدادات لتصلك الطلبات والهاتف في جيبك.', 'Keep the app open, or allow location "all the time" in settings to get orders with the phone in your pocket.')}
            </Txt>
          ) : null}
          <Button
            variant={online ? 'secondary' : 'accent'}
            large={!online}
            busy={busy}
            title={online ? L('أوقف استلام الطلبات', 'Go offline') : L('ابدأ استلام الطلبات', 'Go online')}
            onPress={() => toggle(!online)}
          />
        </View>
      )}
      {notice ? (
        <Txt tone={notice.ok ? 'brand' : 'danger'} accessibilityLiveRegion="polite">
          {notice.text}
        </Txt>
      ) : null}
      {work.offer ? <OfferModal offer={work.offer} onAccept={accept} onReject={reject} onTimeout={() => setWork((w) => (w ? { ...w, offer: null } : w))} /> : null}
    </>
  );
}

/* ---- The offer: full screen, swipe to accept, one tap to skip ---- */

function OfferModal({ offer, onAccept, onReject, onTimeout }: { offer: OfferView; onAccept: (o: OfferView) => void; onReject: (o: OfferView) => void; onTimeout: () => void }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  // Count down from what the server said, on this phone's clock.
  const [receivedAt] = useState(() => Date.now());
  const [left, setLeft] = useState(offer.secondsLeft);
  const [accepting, setAccepting] = useState(false);

  useEffect(() => {
    const t = setInterval(() => {
      const s = Math.max(0, offer.secondsLeft - Math.floor((Date.now() - receivedAt) / 1000));
      setLeft(s);
      if (s <= 0) {
        clearInterval(t);
        onTimeout();
      }
    }, 250);
    return () => clearInterval(t);
  }, [offer, receivedAt, onTimeout]);

  return (
    <Modal visible animationType="slide" onRequestClose={() => undefined}>
      <SafeAreaProvider>
        <Screen
          footer={
            <>
              <SwipeToConfirm
                label={accepting ? L('لحظة…', 'One moment…') : L('اسحب لقبول الطلب', 'Swipe to accept')}
                onConfirm={() => {
                  if (accepting) return;
                  setAccepting(true);
                  onAccept(offer);
                }}
              />
              <Button variant="ghost" title={L('تخطَّ هذا الطلب', 'Skip this one')} onPress={() => onReject(offer)} />
            </>
          }
        >
          <View style={{ backgroundColor: colors.hero, borderRadius: radii.xl, padding: space.xl, gap: space.lg }}>
            <Row style={{ justifyContent: 'space-between' }}>
              <View style={{ gap: space.xs }}>
                <StatusBadge tone="info" label={L('طلب جديد', 'New order')} />
                <Txt variant="label" tone="onHeroMuted">
                  {L('تربح', 'You earn')}
                </Txt>
                <Money amount={toLyd(offer.earnings)} lang={lang} variant="display" tone="accent" />
              </View>
              <RingTimer left={left} total={offer.totalSeconds} />
            </Row>
            <Row gap={space.lg} style={{ flexWrap: 'wrap' }}>
              <Txt tone="onHero">
                {L(`${km(offer.toPickupMeters)} ${offer.toPickupMeters < 1000 ? 'م' : 'كم'} إلى الاستلام`, `${km(offer.toPickupMeters)} ${offer.toPickupMeters < 1000 ? 'm' : 'km'} to pickup`)}
              </Txt>
              {offer.tripMeters != null ? (
                <Txt tone="onHero">{L(`الرحلة ${km(offer.tripMeters)} كم`, `Trip ${km(offer.tripMeters)} km`)}</Txt>
              ) : null}
            </Row>
          </View>

          <Card>
            <Stop icon="store" title={L('استلام', 'Pick up')} detail={zoneName(offer.pickupZone, lang)} />
            <View style={{ height: 20, borderStartWidth: 2, borderColor: colors.border, borderStyle: 'dashed', marginStart: 11 }} />
            <Stop icon="pin" title={L('تسليم', 'Drop off')} detail={zoneName(offer.dropZone, lang) || L('ينتظر موقع الزبون', 'Waiting for the recipient’s pin')} accent />
          </Card>

          <Row gap={space.md}>
            <Card style={{ flex: 1, alignItems: 'center' }}>
              {offer.photoUrl ? (
                <Image source={{ uri: offer.photoUrl }} style={{ width: 72, height: 72, borderRadius: radii.md }} accessibilityLabel={L('صورة الطرد', 'Parcel photo')} />
              ) : (
                <ParcelIcon size={offer.parcel.size} px={40} color={colors.brand} fill={colors.brandSoft} />
              )}
              <Txt variant="label">
                {sizeLabel(offer.parcel.size, L)}
                {offer.parcel.pieces > 1 ? L(` · ${offer.parcel.pieces} قطع`, ` · ${offer.parcel.pieces} pieces`) : ''}
              </Txt>
            </Card>
            <Card style={{ flex: 1, alignItems: 'center' }}>
              <Icon name="cash" color={colors.brand} size={40} strokeWidth={1.8} />
              {offer.cashToCollect > 0 ? (
                <Txt variant="label">
                  {L('تجمع', 'Collect')} <Money amount={toLyd(offer.cashToCollect)} lang={lang} variant="label" />
                </Txt>
              ) : (
                <Txt variant="label">{L('لا نقود تجمعها', 'No cash to collect')}</Txt>
              )}
            </Card>
          </Row>
          <Txt variant="small" tone="muted">
            {L('العنوان الكامل ورقم الزبون يظهران بعد القبول.', 'The full address and phone numbers show after you accept.')}
          </Txt>
        </Screen>
      </SafeAreaProvider>
    </Modal>
  );
}

function RingTimer({ left, total }: { left: number; total: number }) {
  const { colors } = useTheme();
  const { L } = useL();
  const size = 76;
  const r = 32;
  const c = 2 * Math.PI * r;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }} accessibilityLabel={L(`${left} ثانية متبقية`, `${left} seconds left`)}>
      <Svg width={size} height={size} style={{ position: 'absolute', transform: [{ rotate: '-90deg' }] }}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke="rgba(255,255,255,0.2)" strokeWidth={6} fill="none" />
        <Circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={left <= 5 ? colors.warning : colors.accent}
          strokeWidth={6}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${c} ${c}`}
          strokeDashoffset={c * (1 - left / Math.max(1, total))}
        />
      </Svg>
      <Txt variant="title" tone="onHero">
        {left}
      </Txt>
    </View>
  );
}

function Stop({ icon, title, detail, accent }: { icon: 'store' | 'pin'; title: string; detail: string; accent?: boolean }) {
  const { colors } = useTheme();
  return (
    <Row gap={space.md} style={{ alignItems: 'flex-start' }}>
      <Icon name={icon} color={accent ? colors.warning : colors.brand} />
      <View style={{ flex: 1 }}>
        <Txt variant="bodyStrong">{title}</Txt>
        {detail ? (
          <Txt variant="small" tone="muted">
            {detail}
          </Txt>
        ) : null}
      </View>
    </Row>
  );
}

/* ---- The accepted order ---- */

function JobCard({ job }: { job: DriverJobView }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const goingToPickup = job.status === 'assigned';
  const target = goingToPickup ? job.pickup : job.drop;
  const open = (url: string) => Linking.openURL(url).catch(() => undefined);
  const nav = target.lat != null && target.lng != null ? `${target.lat},${target.lng}` : null;

  return (
    <>
      <View style={{ backgroundColor: colors.hero, borderRadius: radii.xl, padding: space.xl, gap: space.md }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <StatusBadge tone="info" label={goingToPickup ? L('في الطريق للاستلام', 'Going to pickup') : L('في الطريق للتسليم', 'Going to drop-off')} />
          <Txt variant="label" tone="onHeroMuted" style={{ writingDirection: 'ltr' }}>
            {job.code}
          </Txt>
        </Row>
        <Txt variant="title" tone="onHero">
          {goingToPickup ? job.seller.shopName ?? job.seller.name ?? L('التاجر', 'The seller') : job.recipient.name}
        </Txt>
        <Txt tone="onHeroMuted">
          {[zoneName(target.zone, lang), goingToPickup ? job.pickup.details : [job.drop.landmark, job.drop.details].filter(Boolean).join(' · ')].filter(Boolean).join(' — ')}
        </Txt>
        <Row style={{ flexWrap: 'wrap' }}>
          {nav ? (
            <>
              <Button variant="accent" icon="navigate" title={L('خرائط Google', 'Google Maps')} onPress={() => open(`https://www.google.com/maps/dir/?api=1&destination=${nav}`)} />
              <Button variant="secondary" icon="navigate" title="Waze" onPress={() => open(`https://waze.com/ul?ll=${nav}&navigate=yes`)} />
            </>
          ) : null}
          <Button
            variant="secondary"
            icon="phone"
            title={goingToPickup ? L('اتصل بالتاجر', 'Call the seller') : L('اتصل بالزبون', 'Call the recipient')}
            onPress={() => open(`tel:${goingToPickup ? job.seller.phone : job.recipient.phone}`)}
          />
        </Row>
      </View>
      <Card>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt variant="label" tone="muted">
            {L('تربح', 'You earn')}
          </Txt>
          <Money amount={toLyd(job.earnings)} lang={lang} variant="bodyStrong" tone="brand" />
        </Row>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt variant="label" tone="muted">
            {L('تجمع من الزبون', 'Collect from the recipient')}
          </Txt>
          <Money amount={toLyd(job.cashToCollect)} lang={lang} variant="bodyStrong" />
        </Row>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt variant="label" tone="muted">
            {L('الطرد', 'Parcel')}
          </Txt>
          <Txt variant="bodyStrong">
            {sizeLabel(job.parcel.size, L)}
            {job.parcel.pieces > 1 ? L(` · ${job.parcel.pieces} قطع`, ` · ${job.parcel.pieces} pieces`) : ''}
          </Txt>
        </Row>
        {job.notes ? <Txt variant="small">{job.notes}</Txt> : null}
      </Card>
      <Card style={{ backgroundColor: colors.surfaceMuted }}>
        <Txt variant="small" tone="muted">
          {L('أزرار المراحل (وصلت، استلمت بصورة من الكاميرا، سلّمت) تصل في التحديث القادم.', 'The step buttons (arrived, picked up with a camera photo, delivered) arrive in the next update.')}
        </Txt>
      </Card>
    </>
  );
}
