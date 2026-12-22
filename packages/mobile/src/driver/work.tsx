import { ringOffer } from './offer-sound';
import { outbox, useOutboxCount } from './outbox';
import { readWork, saveWork } from './work-cache';
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Image, Modal, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import Svg, { Circle } from 'react-native-svg';
import { DocumentExpiry, DOCS_NEEDED_TO_DRIVE, DriverCollectionView, DriverIncentiveView, DriverJobView, errorMessage, HANDLING_LABELS, OfferView, toLyd, tripoliClock } from '@wasly/shared';
import { Button, Card, Field, Icon, Money, ParcelIcon, Row, Screen, StatusBadge, SwipeToConfirm, Txt, useTheme } from '../ds';
import { radii, space } from '../ds/tokens';
import { useAuth } from '../auth';
import { useL } from '../i18n';
import { sizeLabel, zoneName } from '../seller/labels';
import { setLocationSender, setTrackingPace, startTracking, stopTracking, TrackingResult } from './location';
import { JobCard } from './job';
import { onPush } from '../push-token';
import { router } from 'expo-router';
import { CashStrip } from './money';
import { DemandCard } from './demand';
import { CollectionCard } from './collection';
import { MapPin, PinMap } from '../pin-map';

interface Work {
  online: boolean;
  /** A new contract edition is out and this driver has not signed it at the office yet. */
  contractNeeded?: boolean;
  /** The practice delivery comes first (a setting, and only for a driver who never delivered). */
  practiceNeeded?: boolean;
  /** Paused by the give-back rule until then. */
  pausedUntil?: string | null;
  /** Documents ending within 30 days, or ended. */
  documents?: DocumentExpiry[];
  /** Launch bonuses, while the super admin has them on. */
  incentive?: DriverIncentiveView | null;
  offer: OfferView | null;
  job: DriverJobView | null;
  money: { owed: number; limit: number; dueBy: string | null; blocked: 'limit' | 'late' | null };
  /** Payment notices for cash not handed in on time (contract, clause 6). */
  collection?: DriverCollectionView | null;
}

const POLL_MS = 4000;

const clock = (iso: string, lang: string) =>
  new Intl.DateTimeFormat(lang === 'ar' ? 'ar-LY-u-nu-latn' : 'en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Tripoli' }).format(new Date(iso));

const stepName = (path: string, L: (ar: string, en: string) => string) =>
  ({
    arrived: L('الوصول', 'Arrived'),
    'picked-up': L('الاستلام', 'Picked up'),
    delivered: L('التسليم', 'Delivered'),
    failed: L('تعذّر التسليم', 'Not delivered'),
    returned: L('الإرجاع للتاجر', 'Returned'),
  })[path] ?? path;
const km = (m: number) => (m < 1000 ? `${Math.round(m / 50) * 50}` : (m / 1000).toFixed(1));

/**
 * Online and offline, offers and the order in hand. While online the app asks the
 * server every few seconds for an offer (push notifications replace this later).
 */
export function WorkPanel({ demand = false, big = false, onJobChange }: { demand?: boolean; big?: boolean; /** Tells the home screen when an order is in hand. */ onJobChange?: (onJob: boolean) => void }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const { request } = useAuth();
  const [work, setWork] = useState<Work | null>(null);
  const [busy, setBusy] = useState(false);
  const [tracking, setTracking] = useState<TrackingResult | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  /** Just delivered to a saved place: offer a door tip for the next driver. */
  const [tipFor, setTipFor] = useState<string | null>(null);
  /** Shown from the phone's copy, with no signal: when that copy was saved. */
  const [savedCopy, setSavedCopy] = useState<string | null>(null);
  const lastOffer = useRef<string | null>(null);

  useEffect(() => {
    setLocationSender((p) => request('/driver/location', { method: 'POST', body: JSON.stringify(p) }));
    return () => setLocationSender(null);
  }, [request]);

  // Whether the screen has shown the server's state once (after that, steps saved on the phone win).
  const shown = useRef(false);
  useEffect(() => {
    shown.current = !!work;
    // Every change the driver sees is kept, so the app can show it again with no signal.
    if (work) void saveWork(work);
  }, [work]);

  const load = useCallback(async () => {
    try {
      // Steps saved with no signal go first; until they are through, the screen keeps what the driver did.
      await outbox.flush(request);
      const refused = outbox.takeRefused();
      if (refused.length) {
        const lines = refused.map((r) => `• ${stepName(r.path, L)}: ${errorMessage(lang, r.code)}`).join('\n');
        setNotice({
          ok: false,
          text: `${L('خطوات محفوظة على الهاتف رُفضت عند إرسالها. اتصل بالمكتب، فقد أُبلغ بها:', 'Steps saved on the phone were refused when sent. Call the office; they have been told:')}\n${lines}`,
        });
      }
      if (outbox.pending() && shown.current) return;
      const w = await request<Work>('/driver/work');
      setSavedCopy(null);
      setWork(w);
      if (w.offer && w.offer.id !== lastOffer.current) {
        lastOffer.current = w.offer.id;
        void ringOffer();
      }
    } catch {
      // Keep the last state; the next poll tries again. Opened with no signal: the phone's copy.
      if (!shown.current) {
        const copy = await readWork<Work>();
        if (copy && !shown.current) {
          setSavedCopy(copy.savedAt);
          setWork(copy.work);
        }
      }
    }
  }, [request, L, lang]);

  // Poll while online or holding an order (the office may give one to an offline driver),
  // and while the app is open; also once on start.
  const online = work?.online ?? false;
  const onJob = !!work?.job;
  useEffect(() => onJobChange?.(onJob), [onJob, onJobChange]);
  const queued = useOutboxCount();
  // Steps waiting on the phone keep the checks going until they are through.
  const active = online || onJob || queued > 0;
  useEffect(() => {
    load();
    if (!active) return;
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
  }, [active, load]);

  // A notification (a new offer, a cancelled order) means: check now, not at the next poll.
  useEffect(() => onPush(() => load()), [load]);

  // During a delivery the position goes out more often, so the seller and recipient see the driver move.
  useEffect(() => {
    setTrackingPace(onJob ? 'job' : 'idle');
  }, [onJob]);

  // Back online after the app was closed, or given an order while offline: send the location.
  // Offline with nothing in hand: stop.
  useEffect(() => {
    if (active && tracking === null) startTracking().then(setTracking);
    else if (!active && work && tracking !== null) stopTracking().then(() => setTracking(null));
  }, [active, tracking, work]);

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

  const strips = (
    <>
      {work.documents?.length ? <DocumentsStrip documents={work.documents} /> : null}
      {work.incentive && !work.job ? <BonusStrip b={work.incentive} /> : null}
      {work.collection ? <CollectionCard c={work.collection} onOpen={() => router.push('/money' as never)} /> : null}
      {work.money ? <CashStrip money={work.money} onOpen={() => router.push('/money' as never)} /> : null}
    </>
  );
  // At the wheel the order comes first; the notices wait below it.
  const onRoad = big && !!work.job;

  return (
    <>
      {savedCopy ? (
        <View style={{ backgroundColor: colors.dangerSoft, borderRadius: radii.lg, padding: space.md, gap: space.xs }} accessibilityLiveRegion="polite">
          <Txt variant="bodyStrong">{L('لا توجد إشارة', 'No signal')}</Txt>
          <Txt variant="small">
            {L(
              `نعرض طلبك كما حُفظ على الهاتف ${clock(savedCopy, lang)}. أكمل عملك: الخطوات تُحفظ وتُرسل وحدها عند عودة الإشارة.`,
              `Showing your order as saved on the phone at ${clock(savedCopy, lang)}. Carry on: your steps are saved and sent by themselves when the signal is back.`,
            )}
          </Txt>
        </View>
      ) : null}
      {onRoad ? null : strips}
      {work.job ? (
        <JobCard
          job={work.job}
          big={big}
          onChange={(job) => {
            setNotice(null);
            setWork((w) => (w ? { ...w, job } : w));
          }}
          onDone={(d) => {
            setNotice({ ok: true, text: d.text });
            setTipFor(d.tipFor ?? null);
          }}
        />
      ) : work.practiceNeeded && !online ? (
        <View style={{ backgroundColor: colors.hero, borderRadius: radii.xl, padding: space.xl, gap: space.md }}>
          <StatusBadge tone="info" label={L('قبل أول طلب', 'Before your first order')} />
          <Txt variant="title" tone="onHero">{L('أكمل التوصيلة التدريبية', 'Finish the practice delivery')}</Txt>
          <Txt tone="onHeroMuted">{L('دقيقتان على هاتفك، ثم تبدأ العمل.', 'Two minutes on your phone, then you start work.')}</Txt>
          <Button variant="accent" large icon="play" title={L('ابدأ التدريب', 'Start practice')} onPress={() => router.push('/practice' as never)} />
        </View>
      ) : work.contractNeeded && !online ? (
        <View style={{ backgroundColor: colors.dangerSoft, borderRadius: radii.xl, padding: space.xl, gap: space.md }}>
          <StatusBadge tone="problem" label={L('عقد جديد', 'New contract')} />
          <Txt variant="title" accessibilityLiveRegion="polite">
            {L('وقّع العقد الجديد في المكتب', 'Sign the new contract at the office')}
          </Txt>
          <Txt>{errorMessage(lang, 'contract_needed')}</Txt>
        </View>
      ) : work.pausedUntil && !online ? (
        <View style={{ backgroundColor: colors.dangerSoft, borderRadius: radii.xl, padding: space.xl, gap: space.md }}>
          <StatusBadge tone="problem" label={L('إيقاف مؤقت', 'Paused')} />
          <Txt variant="title" accessibilityLiveRegion="polite">
            {L(`تعود الطلبات ${pauseEnd(work.pausedUntil, lang)}`, `Orders come back ${pauseEnd(work.pausedUntil, lang)}`)}
          </Txt>
          <Txt>{errorMessage(lang, 'driver_paused')}</Txt>
        </View>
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
      {queued ? (
        <StatusBadge
          tone="waiting"
          label={L(`${queued} خطوة محفوظة على الهاتف: تُرسل وحدها عند عودة الإشارة`, `${queued} step${queued === 1 ? '' : 's'} saved on the phone: sent by itself when the signal is back`)}
        />
      ) : null}
      {onRoad ? strips : null}
      {tipFor ? <DoorTipCard orderId={tipFor} onClose={() => setTipFor(null)} /> : null}
      {notice ? (
        <Txt tone={notice.ok ? 'brand' : 'danger'} accessibilityLiveRegion="polite">
          {notice.text}
        </Txt>
      ) : null}
      {/* Between orders only: where to wait for the next one. */}
      {demand && online && !work.job ? <DemandCard /> : null}
      {work.offer ? <OfferModal offer={work.offer} onAccept={accept} onReject={reject} onTimeout={() => setWork((w) => (w ? { ...w, offer: null } : w))} /> : null}
    </>
  );
}

/* ---- The offer: full screen, swipe to accept, one tap to skip ---- */

export function OfferModal({ offer, practice, onAccept, onReject, onTimeout }: { offer: OfferView; /** A made-up offer: say so on the screen. */ practice?: boolean; onAccept: (o: OfferView) => void; onReject: (o: OfferView) => void; onTimeout: () => void }) {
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
          {practice ? (
            <View style={{ backgroundColor: colors.warningSoft, borderRadius: radii.lg, padding: space.md }}>
              <Txt variant="bodyStrong">{L('تدريب، ليس طلبًا حقيقيًا', 'Practice, not a real order')}</Txt>
            </View>
          ) : null}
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

          <PinMap
            height={150}
            pins={[
              { ...offer.pickupAt, kind: 'pickup', label: L('الاستلام', 'Pickup') },
              ...(offer.dropNear ? [{ ...offer.dropNear, kind: 'drop', label: L('التسليم (تقريبًا)', 'Drop-off (roughly)') } as MapPin] : []),
            ]}
            showsMe
          />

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
              {offer.window ? (
                <Txt variant="bodyStrong" style={{ textAlign: 'center' }}>
                  {offer.window.kind === 'soon' || offer.window.kind === 'slot'
                    ? L(`⏰ التسليم ${tripoliClock(offer.window.start)}–${tripoliClock(offer.window.end)}`, `⏰ Deliver ${tripoliClock(offer.window.start)}–${tripoliClock(offer.window.end)}`)
                    : L(`⏰ التسليم بعد ${tripoliClock(offer.window.start)}`, `⏰ Deliver after ${tripoliClock(offer.window.start)}`)}
                </Txt>
              ) : null}
              {offer.handling?.length ? (
                <Txt variant="small" style={{ textAlign: 'center' }} accessibilityLabel={offer.handling.map((h) => HANDLING_LABELS[h][lang]).join('، ')}>
                  {offer.handling.map((h) => `${HANDLING_LABELS[h].icon} ${HANDLING_LABELS[h][lang]}`).join(' · ')}
                </Txt>
              ) : null}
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

/** "Thursday 14:30", in Tripoli time. */
function pauseEnd(iso: string, lang: string) {
  return new Date(iso).toLocaleString(lang === 'ar' ? 'ar-LY' : 'en-GB', { timeZone: 'Africa/Tripoli', weekday: 'long', hour: '2-digit', minute: '2-digit' });
}

const DOC_NAME: Record<DocumentExpiry['doc'], [string, string]> = {
  id_card: ['البطاقة الشخصية', 'Your ID card'],
  licence: ['رخصة القيادة', 'Your driving licence'],
  vehicle_papers: ['أوراق المركبة', 'Your vehicle papers'],
};

/** Licence, ID or vehicle papers ending soon: renew and bring them to the office. */
function DocumentsStrip({ documents }: { documents: DocumentExpiry[] }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const ended = documents.some((d) => d.daysLeft < 0 && DOCS_NEEDED_TO_DRIVE.includes(d.doc));
  const when = (n: number) =>
    n > 1 ? L(`تنتهي بعد ${n} يومًا`, `ends in ${n} days`) : n === 1 ? L('تنتهي غدًا', 'ends tomorrow') : n === 0 ? L('تنتهي اليوم', 'ends today') : L('انتهت', 'has expired');
  return (
    <View style={{ backgroundColor: ended ? colors.dangerSoft : colors.warningSoft, borderRadius: radii.xl, padding: space.lg, gap: space.sm }}>
      <StatusBadge tone={ended ? 'problem' : 'waiting'} label={L('وثائقك', 'Your documents')} />
      {documents.map((d) => (
        <Txt key={d.doc} variant="body" accessibilityLiveRegion="polite">
          {L(DOC_NAME[d.doc][0], DOC_NAME[d.doc][1])} {when(d.daysLeft)}
        </Txt>
      ))}
      <Txt tone="muted">
        {ended
          ? errorMessage(lang, 'document_expired')
          : L('جدّدها وأحضرها إلى مكتب وصّلي قبل أن تنتهي حتى لا تتوقف طلباتك.', 'Renew them and bring them to the Wasly office before they end, so your orders don’t stop.')}
      </Txt>
    </View>
  );
}

/** Launch bonuses: what an early delivery adds, and progress to today's target. */
function BonusStrip({ b }: { b: DriverIncentiveView }) {
  const { L } = useL();
  const { colors } = useTheme();
  if (!b.launch && !b.daily) return null;
  return (
    <View style={{ backgroundColor: colors.brandSoft, borderRadius: radii.xl, padding: space.lg, gap: space.sm }}>
      <StatusBadge tone="done" label={L('مكافآت', 'Bonuses')} />
      {b.launch ? (
        <Txt variant="body">
          {L(
            `+${toLyd(b.launch.amount)} د.ل على كل توصيلة، لآخر ${b.launch.left} توصيلات من بدايتك.`,
            `+${toLyd(b.launch.amount)} LYD on each delivery, for ${b.launch.left} more of your first deliveries.`,
          )}
        </Txt>
      ) : null}
      {b.daily ? (
        <Txt variant="body" accessibilityLiveRegion="polite">
          {b.daily.reached
            ? L(`وصلت إلى هدف اليوم وأخذت ${toLyd(b.daily.amount)} د.ل. أحسنت!`, `You reached today’s target and earned ${toLyd(b.daily.amount)} LYD. Well done!`)
            : L(
                `هدف اليوم: ${b.daily.done} من ${b.daily.target} توصيلات، ثم ${toLyd(b.daily.amount)} د.ل مكافأة.`,
                `Today’s target: ${b.daily.done} of ${b.daily.target} deliveries, then a ${toLyd(b.daily.amount)} LYD bonus.`,
              )}
        </Txt>
      ) : null}
      {b.endsOn ? <Txt tone="muted">{L(`حتى ${b.endsOn}`, `Until ${b.endsOn}`)}</Txt> : null}
    </View>
  );
}

/** After delivering to a saved place: one short tip about the door, for the next driver. */
function DoorTipCard({ orderId, onClose }: { orderId: string; onClose: () => void }) {
  const { L, lang } = useL();
  const { request } = useAuth();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function send() {
    setBusy(true);
    setError(null);
    try {
      await request(`/driver/orders/${orderId}/door-tip`, { method: 'POST', body: JSON.stringify({ text: text.trim() }) });
      onClose();
    } catch (e) {
      setError(errorMessage(lang, (e as { code?: string }).code ?? 'network'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <Txt variant="bodyStrong">{L('نصيحة للسائق الجاي؟', 'A tip for the next driver?')}</Txt>
      <Txt tone="muted">{L('مثلاً: الباب الأزرق جنب الصيدلية، الدور الثاني.', 'For example: blue door next to the pharmacy, second floor.')}</Txt>
      <Field label={L('النصيحة', 'Tip')} value={text} onChangeText={setText} maxLength={160} />
      {error ? <Txt tone="danger">{error}</Txt> : null}
      <Row>
        <Button title={L('أرسل', 'Send')} disabled={busy || text.trim().length < 3} onPress={send} />
        <Button variant="secondary" title={L('لا، شكرًا', 'No thanks')} onPress={onClose} />
      </Row>
    </Card>
  );
}
