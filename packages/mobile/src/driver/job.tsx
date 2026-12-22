import { useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { Image } from 'expo-image';
import { VoicePlayer } from '../voice';
import { router } from 'expo-router';
import { distanceMeters, DriverJobView, errorMessage, FAIL_REASONS, HANDLING_LABELS, HandlingOption, PhotoKind, FAIL_REASONS_NEEDING_WAIT, FailReason, RELEASE_REASONS, ReleaseReason, toLyd, tripoliClock, windowLabel } from '@wasly/shared';
import { Button, Card, Chip, Field, Icon, Money, Row, StatusBadge, SwipeToConfirm, Toggle, Txt, useTheme } from '../ds';
import { radii, space } from '../ds/tokens';
import { useAuth } from '../auth';
import { useL } from '../i18n';
import { PhotoPicker, PhotoUploads, usePhotoUploads } from '../photos';
import { usePref } from '../prefs';
import { outbox, QueuedPath } from './outbox';
import { MapPin, PinMap } from '../pin-map';
import * as Location from 'expo-location';
import { sizeLabel, zoneName } from '../seller/labels';

type L = ReturnType<typeof useL>['L'];

export const failReasonLabel = (r: FailReason, L: L) =>
  ({
    no_answer: L('الزبون لا يرد', 'The recipient doesn’t answer'),
    wrong_address: L('العنوان خطأ أو غير موجود', 'Wrong or missing address'),
    refused: L('الزبون رفض الاستلام', 'The recipient refused it'),
    unsafe: L('المكان غير آمن', 'The place isn’t safe'),
    other: L('سبب آخر', 'Another reason'),
  })[r];

const releaseReasonLabel = (r: ReleaseReason, L: L) =>
  ({
    vehicle_problem: L('عطل في المركبة', 'Vehicle problem'),
    too_far: L('المسافة بعيدة', 'Too far'),
    seller_not_ready: L('التاجر غير جاهز', 'The seller isn’t ready'),
    bad_packaging: L('التغليف غير كافٍ', 'Packaging not good enough'),
    emergency: L('ظرف طارئ', 'An emergency'),
    other: L('سبب آخر', 'Another reason'),
  })[r];

/** A step's photos: uploaded, and taken with no signal (sent later with the step). */
export interface StepPhotos {
  ids: string[];
  waiting: string[];
}
const stepPhotos = (u: PhotoUploads): StepPhotos => ({ ids: u.ids, waiting: u.waiting });
/** Enough photos for a step that needs one, counting those waiting for signal. */
const hasPhotos = (u: PhotoUploads) => u.ids.length + u.waiting.length > 0 && !u.uploading && !u.refused;
const NETWORK = Symbol('network');

/** Done is the end of the job: delivered, or the parcel is back with the seller. */
export interface JobDone {
  text: string;
  /** Delivered to a saved place: the order the driver can leave a door tip on. */
  tipFor?: string;
}

/** Within this many metres of the stop, the app offers the "I've arrived" swipe first. */
const NEAR_M = 120;

/**
 * How far the driver is from where they are heading, from the phone's last
 * known place (the tracking already keeps it fresh). Null when unknown.
 */
function useMetresTo(target: { lat: number | null; lng: number | null } | null): number | null {
  const [m, setM] = useState<number | null>(null);
  const lat = target?.lat ?? null;
  const lng = target?.lng ?? null;
  useEffect(() => {
    if (lat == null || lng == null) return setM(null);
    let live = true;
    const look = () =>
      Location.getLastKnownPositionAsync({ maxAge: 60_000 })
        .then((p) => live && setM(p ? distanceMeters({ lat: p.coords.latitude, lng: p.coords.longitude }, { lat, lng }) : null))
        .catch(() => undefined);
    look();
    const t = setInterval(look, 15_000);
    return () => {
      live = false;
      clearInterval(t);
    };
  }, [lat, lng]);
  return m;
}

/**
 * The order in hand, one step at a time. Each step is a swipe, and every
 * proof photo comes from the camera there and then, never from the gallery.
 */
export function JobCard({ job, big = false, onChange, onDone }: { job: DriverJobView; /** Three large controls while on the way. */ big?: boolean; onChange: (job: DriverJobView | null) => void; onDone: (d: JobDone) => void }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const { request } = useAuth();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const toSeller = job.status !== 'picked_up';
  const waitingToArrive = (job.status === 'assigned' && !job.arrivedPickupAt) || (job.status === 'picked_up' && !job.arrivedDropAt);
  const metres = useMetresTo(waitingToArrive ? (job.status === 'assigned' ? job.pickup : job.drop) : null);
  /** On the road (to the shop, to the customer, or back to the shop): only what is needed at the wheel. */
  const driving = big && (waitingToArrive || job.status === 'failed');
  const [moreOpen, setMoreOpen] = useState(false);
  const leg = `${job.orderId}:${job.status}`;
  useEffect(() => setMoreOpen(false), [leg]);
  const unread = (job.unread.seller_driver ?? 0) + (job.unread.driver_recipient ?? 0);
  const near = metres != null && metres <= NEAR_M;
  const target = toSeller ? job.pickup : job.drop;
  const nav = target.lat != null && target.lng != null ? `${target.lat},${target.lng}` : null;
  const open = (url: string) => Linking.openURL(url).catch(() => undefined);

  async function send<T>(path: string, body?: object, quietNetwork = false): Promise<T | null | typeof NETWORK> {
    setBusy(true);
    setError(null);
    try {
      return await request<T>(`/driver/job/${path}`, { method: 'POST', body: body ? JSON.stringify(body) : undefined });
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'network';
      // On a weak network the step may have gone through and only the answer was lost.
      if (['network', 'wrong_step', 'not_found', 'in_progress'].includes(code) && (await alreadyDone(path))) return null;
      if (code === 'network' && quietNetwork) return NETWORK;
      setError(errorMessage(lang, code));
      return null;
    } finally {
      setBusy(false);
    }
  }

  /**
   * A step that also works with no signal: sent now when it can be, otherwise saved on the
   * phone (photos too) and the screen moves on; the phone sends it once there is signal.
   */
  async function act<T>(path: QueuedPath, body: Record<string, unknown>, photos?: { kind: PhotoKind; p: StepPhotos }): Promise<T | null | 'queued'> {
    // Behind a step already waiting on the phone, or with a photo still on it: wait in line.
    const mustQueue = outbox.pending(job.orderId) > 0 || (photos?.p.waiting.length ?? 0) > 0;
    if (!mustQueue) {
      const r = await send<T>(path, photos ? { ...body, photoIds: photos.p.ids } : body, true);
      if (r !== NETWORK) return r;
    }
    // The recipient's code is checked by the server there and then: it needs signal.
    if (path === 'delivered' && job.needsCode) {
      setError(L('لا اتصال: رمز الاستلام يحتاج اتصالًا. انتظر الإشارة ثم اسحب مرة أخرى.', 'No connection: the recipient’s code needs signal. Wait for it, then swipe again.'));
      return null;
    }
    await outbox.add({ orderId: job.orderId, path, body, photoKind: photos?.kind, uris: photos?.p.waiting, photoIds: photos?.p.ids });
    void outbox.flush(request);
    const now = new Date().toISOString();
    if (path === 'arrived') onChange(job.status === 'assigned' ? { ...job, arrivedPickupAt: job.arrivedPickupAt ?? now } : { ...job, arrivedDropAt: job.arrivedDropAt ?? now });
    if (path === 'picked-up') onChange({ ...job, status: 'picked_up', arrivedPickupAt: job.arrivedPickupAt ?? now });
    if (path === 'failed') onChange({ ...job, status: 'failed', arrivedDropAt: job.arrivedDropAt ?? now });
    if (path === 'delivered' || path === 'returned') {
      onChange(null);
      onDone({ text: L('حفظنا الخطوة على الهاتف لعدم وجود اتصال. تُرسل وحدها عند عودة الإشارة.', 'Saved on the phone: there is no connection. It sends by itself when the signal is back.') });
    }
    return 'queued';
  }

  /** Reads the job again; if it moved on, shows where it is now instead of an error. */
  async function alreadyDone(path: string): Promise<boolean> {
    const now = await request<{ job: DriverJobView | null }>('/driver/work')
      .then((w) => w.job)
      .catch(() => undefined);
    if (now === undefined) return false;
    if (!now || now.orderId !== job.orderId) {
      onChange(now);
      if (path === 'delivered') onDone({ text: L('سلّمت الطلب.', 'Delivered.') });
      if (path === 'returned') onDone({ text: L('أرجعت الطرد للتاجر. شكرًا لك.', 'The parcel is back with the seller. Thank you.') });
      return true;
    }
    if (now.status !== job.status || !!now.arrivedPickupAt !== !!job.arrivedPickupAt || !!now.arrivedDropAt !== !!job.arrivedDropAt) {
      onChange(now);
      return true;
    }
    return false;
  }

  async function step(path: QueuedPath, body: Record<string, unknown> = {}, photos?: { kind: PhotoKind; p: StepPhotos }) {
    const next = await act<DriverJobView>(path, body, photos);
    if (next && next !== 'queued') onChange(next);
  }

  function call(to: 'seller' | 'recipient') {
    // Logged first: calls to the recipient count towards a failed delivery.
    request('/driver/job/call', { method: 'POST', body: JSON.stringify({ to }) })
      .then(async () => onChange(await request<{ job: DriverJobView | null }>('/driver/work').then((w) => w.job)))
      .catch(() => undefined);
    open(`tel:${to === 'seller' ? (job.pickup.phone ?? job.seller.phone) : job.recipient.phone}`);
  }

  const headline =
    job.status === 'assigned'
      ? job.arrivedPickupAt
        ? L('عند التاجر', 'At the seller')
        : L('في الطريق للاستلام', 'Going to pickup')
      : job.status === 'picked_up'
        ? job.arrivedDropAt
          ? L('عند الزبون', 'At the recipient')
          : L('في الطريق للتسليم', 'Going to drop-off')
        : L('أرجع الطرد للتاجر', 'Take the parcel back to the seller');

  const chats = (
        <Row style={{ flexWrap: 'wrap' }}>
          {(['seller_driver', 'driver_recipient'] as const).map((thread) => {
            const n = job.unread[thread] ?? 0;
            const title = thread === 'seller_driver' ? L('راسل التاجر', 'Message the seller') : L('راسل الزبون', 'Message the recipient');
            return (
              <Button
                key={thread}
                variant={n ? 'accent' : 'secondary'}
                icon="chat"
                title={n ? `${title} · ${n}` : title}
                onPress={() => router.push(`/chat/${job.orderId}/${thread}` as never)}
              />
            );
          })}
        </Row>
  );
  const info = (
    <>
      <PinMap pins={jobPins(job, L)} showsMe />

      {job.window ? (
        <Card>
          <Txt variant="bodyStrong">{`⏰ ${windowLabel({ ...job.window }, lang)}`}</Txt>
          <Txt tone="muted">{L(`الزبون موجود من ${tripoliClock(job.window.start)} إلى ${tripoliClock(job.window.end)}. لا تصل قبلها.`, `The customer is home ${tripoliClock(job.window.start)}–${tripoliClock(job.window.end)}. Don't arrive before.`)}</Txt>
        </Card>
      ) : null}
      {job.handling?.length ? <HandlingBanner handling={job.handling} /> : null}

      {toSeller && (job.pickup.note || job.pickup.storefrontUrl || job.noteVoice || (job.status === 'assigned' && job.notes)) ? (
        <Card>
          <Txt variant="label" tone="muted">{L('عند الاستلام', 'At pickup')}</Txt>
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1, gap: space.xs }}>
              {job.pickup.note ? <Txt variant="bodyStrong">📝 {job.pickup.note}</Txt> : null}
              {job.status === 'assigned' && job.notes ? <Txt>{job.notes}</Txt> : null}
              {job.status === 'assigned' && job.noteVoice ? <VoicePlayer voice={job.noteVoice} /> : null}
            </View>
            {job.pickup.storefrontUrl ? (
              <Image source={{ uri: job.pickup.storefrontUrl }} style={{ width: 96, height: 96, borderRadius: radii.md }} accessibilityLabel={L('واجهة المحل', 'Storefront')} />
            ) : null}
          </Row>
        </Card>
      ) : null}
    </>
  );
  const steps = (
    <>
      {near ? (
        <Card style={{ borderColor: colors.brand, borderWidth: 2 }}>
          <Row style={{ gap: space.sm, alignItems: 'center' }}>
            <Icon name="pin" color={colors.brand} />
            <Txt style={{ flex: 1 }}>
              {job.status === 'assigned'
                ? L('يبدو أنك وصلت إلى التاجر. اسحب بالأسفل ليعرف أنك هنا.', 'Looks like you’re at the seller. Swipe below so they know you’re here.')
                : L('يبدو أنك وصلت إلى الزبون. اسحب بالأسفل ليعرف أنك هنا.', 'Looks like you’re at the recipient. Swipe below so they know you’re here.')}
            </Txt>
          </Row>
        </Card>
      ) : null}

      {job.status === 'assigned' ? (
        job.arrivedPickupAt ? (
          <PickupStep key="pickup" fragile={!!job.handling?.includes('fragile')} busy={busy} onSubmit={(p) => step('picked-up', {}, { kind: 'pickup', p })} />
        ) : (
          <SwipeToConfirm label={busy ? L('لحظة…', 'One moment…') : L('اسحب: وصلت إلى التاجر', 'Swipe: I’m at the seller')} onConfirm={() => !busy && step('arrived')} />
        )
      ) : null}

      {job.status === 'picked_up' ? (
        job.arrivedDropAt && job.tryAtDoor && !job.tryAtDoor.outcome ? (
          <TryStep
            key="try"
            job={job}
            busy={busy}
            onStart={() => send<DriverJobView>('try-start').then((r) => r && r !== NETWORK && onChange(r))}
            onOutcome={(body) => send<DriverJobView>('try-outcome', body).then((r) => r && r !== NETWORK && onChange(r))}
          />
        ) : job.arrivedDropAt ? (
          <DropStep key="drop" job={job} busy={busy} onDeliver={({ photos, ...body }) => act<{ cashCollected: number; earnings: number; bonus?: number; canTip?: boolean }>('delivered', body, { kind: 'delivery', p: photos }).then((r) => {
            if (r && r !== 'queued') {
              onChange(null);
              const extra = r.bonus ? L(` ومكافأة ${toLyd(r.bonus)} د.ل.`, ` plus a ${toLyd(r.bonus)} LYD bonus.`) : '.';
              onDone({ text: L(`سلّمت الطلب. ربحت ${toLyd(r.earnings)} د.ل`, `Delivered. You earned ${toLyd(r.earnings)} LYD`) + extra, tipFor: r.canTip ? job.orderId : undefined });
            }
          })} onFail={({ photos, ...body }) => step('failed', body, { kind: 'attempt', p: photos })} />
        ) : (
          <SwipeToConfirm label={busy ? L('لحظة…', 'One moment…') : L('اسحب: وصلت إلى الزبون', 'Swipe: I’m at the recipient')} onConfirm={() => !busy && step('arrived')} />
        )
      ) : null}

      {job.status === 'failed' ? (
        <ReturnStep
          key="return"
          busy={busy}
          onSubmit={(p) =>
            act('returned', {}, { kind: 'return', p }).then((r) => {
              if (r && r !== 'queued') {
                onChange(null);
                onDone({ text: L('أرجعت الطرد للتاجر. شكرًا لك.', 'The parcel is back with the seller. Thank you.') });
              }
            })
          }
        />
      ) : null}

      {error ? (
        <Txt tone="danger" accessibilityLiveRegion="polite">
          {error}
        </Txt>
      ) : null}
    </>
  );
  const rest = (
    <>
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

      {job.status === 'assigned' ? <ReleaseLink busy={busy} onRelease={(body) => send('release', body).then((r) => r !== null && r !== NETWORK && onChange(null))} /> : null}
    </>
  );

  if (driving) {
    return (
      <>
        <DrivingCard
          headline={headline}
          code={job.code}
          failed={job.status === 'failed'}
          place={toSeller ? (job.seller.shopName ?? job.seller.name ?? L('التاجر', 'The seller')) : job.recipient.name}
          detail={[zoneName(target.zone, lang), toSeller ? (job.pickup.building ?? job.pickup.details) : (job.drop.landmark ?? job.drop.details)].filter(Boolean).join(' — ')}
          note={
            !toSeller && job.window
              ? L(`⏰ لا تصل قبل ${tripoliClock(job.window.start)}`, `⏰ Don’t arrive before ${tripoliClock(job.window.start)}`)
              : !toSeller && job.handling?.includes('fragile')
                ? L('قابل للكسر: سُق على مهل', 'Fragile: drive gently')
                : null
          }
          nav={nav}
          callLabel={toSeller ? L('اتصل بالتاجر', 'Call the seller') : L('اتصل بالزبون', 'Call the recipient')}
          onCall={() => call(toSeller ? 'seller' : 'recipient')}
          onOpen={open}
        />
        {steps}
        <Button
          variant={unread && !moreOpen ? 'accent' : 'secondary'}
          large
          icon={moreOpen ? 'close' : unread ? 'chat' : 'list'}
          title={moreOpen ? L('إخفاء', 'Hide') : unread ? L(`المزيد · ${unread} رسالة جديدة`, `More · ${unread} new message${unread === 1 ? '' : 's'}`) : L('المزيد', 'More')}
          onPress={() => setMoreOpen((v) => !v)}
        />
        {moreOpen ? (
          <>
            {chats}
            {info}
            {rest}
          </>
        ) : null}
      </>
    );
  }

  return (
    <>
      <View style={{ backgroundColor: job.status === 'failed' ? colors.warningSoft : colors.hero, borderRadius: radii.xl, padding: space.xl, gap: space.md }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <StatusBadge tone={job.status === 'failed' ? 'problem' : 'info'} label={headline} />
          <Txt variant="label" tone={job.status === 'failed' ? 'muted' : 'onHeroMuted'} style={{ writingDirection: 'ltr' }}>
            {job.code}
          </Txt>
        </Row>
        <Txt variant="title" tone={job.status === 'failed' ? 'default' : 'onHero'}>
          {toSeller ? (job.seller.shopName ?? job.seller.name ?? L('التاجر', 'The seller')) : job.recipient.name}
        </Txt>
        {toSeller && (job.pickup.label || job.pickup.building) ? (
          <Txt variant="bodyStrong" tone={job.status === 'failed' ? 'default' : 'onHero'}>
            {[job.pickup.label, job.pickup.building].filter(Boolean).join(' · ')}
          </Txt>
        ) : null}
        <Txt tone={job.status === 'failed' ? 'muted' : 'onHeroMuted'}>
          {[zoneName(target.zone, lang), toSeller ? job.pickup.details : [job.drop.landmark, job.drop.details].filter(Boolean).join(' · ')].filter(Boolean).join(' — ')}
        </Txt>
        {!toSeller && job.drop.door ? (
          <View style={{ backgroundColor: colors.surface, borderRadius: radii.lg, padding: space.md, gap: space.xs }}>
            <Txt variant="bodyStrong">
              {`📍 «${job.drop.door.name}»`}
              {job.drop.door.verified ? L(' · ✓ موقع مؤكد', ' · ✓ Confirmed place') : ''}
            </Txt>
            {job.drop.door.tips.length ? (
              job.drop.door.tips.map((t) => (
                <Txt key={t.id} tone="muted">
                  {`💡 ${t.text}`}
                </Txt>
              ))
            ) : (
              <Txt tone="muted">{L('ما فيش نصائح عن الباب بعد.', 'No door tips yet.')}</Txt>
            )}
          </View>
        ) : null}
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
            title={toSeller ? L('اتصل بالتاجر', 'Call the seller') : L('اتصل بالزبون', 'Call the recipient')}
            onPress={() => call(toSeller ? 'seller' : 'recipient')}
          />
        </Row>
        {chats}
      </View>

      {info}
      {steps}
      {rest}
    </>
  );
}

/* ---- On the road: the place, the map, a call. Nothing else until the driver stops ---- */

type NavApp = 'google' | 'waze';
const NAV_URL: Record<NavApp, (at: string) => string> = {
  google: (at) => `https://www.google.com/maps/dir/?api=1&destination=${at}`,
  waze: (at) => `https://waze.com/ul?ll=${at}&navigate=yes`,
};
const NAV_NAME: Record<NavApp, [string, string]> = { google: ['خرائط Google', 'Google Maps'], waze: ['Waze', 'Waze'] };

export function DrivingCard({
  headline,
  code,
  failed,
  place,
  detail,
  note,
  nav,
  callLabel,
  onCall,
  onOpen,
}: {
  headline: string;
  code: string;
  failed?: boolean;
  place: string;
  detail: string;
  note?: string | null;
  /** "lat,lng"; null until the recipient sends their pin. */
  nav: string | null;
  callLabel: string;
  onCall: () => void;
  onOpen: (url: string) => void;
}) {
  const { L } = useL();
  const { colors } = useTheme();
  // The map app is chosen once; holding the button down changes it.
  const [saved, setSaved] = usePref('wasly_nav_app');
  const [choosing, setChoosing] = useState(false);
  const app: NavApp | null = saved === 'google' || saved === 'waze' ? saved : null;
  const go = (a: NavApp) => {
    setSaved(a);
    setChoosing(false);
    if (nav) onOpen(NAV_URL[a](nav));
  };
  return (
    <View style={{ backgroundColor: failed ? colors.warningSoft : colors.hero, borderRadius: radii.xl, padding: space.xl, gap: space.lg }}>
      <Row style={{ justifyContent: 'space-between' }}>
        <StatusBadge tone={failed ? 'problem' : 'info'} label={headline} />
        <Txt variant="label" tone={failed ? 'muted' : 'onHeroMuted'} style={{ writingDirection: 'ltr' }}>
          {code}
        </Txt>
      </Row>
      <View>
        <Txt variant="display" tone={failed ? 'default' : 'onHero'} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7} style={{ paddingBottom: space.sm }}>
          {place}
        </Txt>
        {detail ? (
          <Txt variant="heading" tone={failed ? 'muted' : 'onHeroMuted'} numberOfLines={3}>
            {detail}
          </Txt>
        ) : null}
      </View>
      {note ? <Txt variant="heading" tone={failed ? 'default' : 'accent'}>{note}</Txt> : null}
      {nav ? (
        choosing || (saved !== undefined && !app) ? (
          <View style={{ gap: space.md }}>
            <Txt variant="bodyStrong" tone={failed ? 'default' : 'onHero'}>
              {L('أي خريطة تستعمل؟ نتذكّرها لك.', 'Which map do you use? We remember it.')}
            </Txt>
            {(['google', 'waze'] as const).map((a) => (
              <Button key={a} huge variant="accent" icon="navigate" title={L(...NAV_NAME[a])} onPress={() => go(a)} />
            ))}
          </View>
        ) : (
          <View style={{ gap: space.xs }}>
            <Button
              huge
              variant="accent"
              icon="navigate"
              title={L('افتح الخريطة', 'Open the map')}
              hint={L('اضغط مطولًا لتغيير تطبيق الخريطة', 'Hold to change the map app')}
              onPress={() => app && go(app)}
              onLongPress={() => setChoosing(true)}
            />
            <Txt variant="small" tone={failed ? 'muted' : 'onHeroMuted'} style={{ textAlign: 'center' }}>
              {app ? L(`${NAV_NAME[app][0]} · اضغط مطولًا لتغييرها`, `${NAV_NAME[app][1]} · hold to change`) : ''}
            </Txt>
          </View>
        )
      ) : null}
      <Button huge variant="secondary" icon="phone" title={callLabel} onPress={onCall} />
    </View>
  );
}

/* ---- At the seller: photograph the parcel, then swipe ---- */

function PickupStep({ busy, fragile, onSubmit }: { busy: boolean; fragile: boolean; onSubmit: (p: StepPhotos) => void }) {
  const { L } = useL();
  const uploads = usePhotoUploads('pickup', 3);
  const ready = hasPhotos(uploads);
  return (
    <Card>
      <Txt variant="bodyStrong">
        {fragile ? L('قابل للكسر: صوّر التغليف قبل أن تستلمه', 'Fragile: photograph the packaging before you take it') : L('صوّر الطرد قبل أن تستلمه', 'Photograph the parcel before you take it')}
      </Txt>
      <PhotoPicker
        uploads={uploads}
        cameraOnly
        hint={
          fragile
            ? L('من الكاميرا فقط. صوّر التغليف بوضوح. إن كان لا يحمي الطرد، لا تستلمه واختر «التغليف غير كافٍ».', 'Camera only. Show the packaging clearly. If it would not protect the parcel, don’t take it: choose “Packaging not good enough”.')
            : L('من الكاميرا فقط. تأكد أن الطرد واضح وسليم.', 'Camera only. Make sure the parcel is clear and undamaged.')
        }
      />
      {ready ? (
        <SwipeToConfirm label={busy ? L('لحظة…', 'One moment…') : L('اسحب: استلمت الطرد', 'Swipe: I have the parcel')} onConfirm={() => !busy && onSubmit(stepPhotos(uploads))} />
      ) : null}
      <WaitingPhotos uploads={uploads} />
    </Card>
  );
}

/** Photos taken with no signal: they go with the step later. */
function WaitingPhotos({ uploads }: { uploads: PhotoUploads }) {
  const { L } = useL();
  return uploads.waiting.length ? (
    <Txt variant="small" tone="muted" accessibilityLiveRegion="polite">
      {L('لا اتصال الآن: نحفظ الصور مع الخطوة ونرسلها عند عودة الإشارة.', 'No connection now: the photos are kept with the step and sent when the signal is back.')}
    </Txt>
  ) : null;
}

/* ---- At the recipient: deliver, or report why not ---- */

function DropStep({
  job,
  busy,
  onDeliver,
  onFail,
}: {
  job: DriverJobView;
  busy: boolean;
  onDeliver: (body: { photos: StepPhotos; cashConfirmed: boolean; code?: string }) => void;
  onFail: (body: { reason: FailReason; note?: string; photos: StepPhotos }) => void;
}) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const [failing, setFailing] = useState(false);
  const uploads = usePhotoUploads('delivery', 3);
  const [cash, setCash] = useState(false);
  const [code, setCode] = useState('');
  const needsCash = job.cashToCollect > 0;
  const photoOk = !job.deliveryPhotoRequired || uploads.ids.length + uploads.waiting.length > 0;
  // A bank-transfer order waits until the office sees the money arrive.
  const transferWait = !!job.transfer && job.transfer.mustConfirm && !job.transfer.confirmed;
  const ready = !transferWait && photoOk && !uploads.uploading && !uploads.refused && (!needsCash || cash) && (!job.needsCode || /^\d{4}$/.test(code));

  if (failing) return <FailStep job={job} busy={busy} onFail={onFail} onBack={() => setFailing(false)} />;

  return (
    <>
      <Card>
        <Txt variant="bodyStrong">{L('سلّم الطرد', 'Hand over the parcel')}</Txt>
        {needsCash ? (
          <Toggle
            label={L(`استلمت ${toLyd(job.cashToCollect)} د.ل نقدًا`, `I collected ${toLyd(job.cashToCollect)} LYD in cash`)}
            detail={L('عدّ النقود أمام الزبون قبل أن تسلّمه الطرد.', 'Count the cash in front of the recipient before you hand over the parcel.')}
            value={cash}
            onChange={setCash}
          />
        ) : job.transfer ? (
          <View style={{ gap: space.xs, backgroundColor: job.transfer.confirmed ? colors.brandSoft : colors.warningSoft, borderRadius: radii.md, padding: space.md }} accessibilityLiveRegion="polite">
            <Row gap={space.sm}>
              <Icon name={job.transfer.confirmed ? 'check' : 'clock'} color={job.transfer.confirmed ? colors.brand : colors.warning} />
              <Txt variant="bodyStrong" style={{ flex: 1 }}>
                {job.transfer.confirmed
                  ? L('دفع الزبون بالتحويل، ووصل المال. لا تجمع نقودًا.', 'Paid by bank transfer; the money arrived. Collect no cash.')
                  : L(`ينتظر وصول تحويل ${toLyd(job.transfer.amount)} د.ل`, `Waiting for a ${toLyd(job.transfer.amount)} LYD bank transfer`)}
              </Txt>
            </Row>
            {!job.transfer.confirmed ? (
              <Txt variant="small" tone="muted">
                {job.transfer.mustConfirm
                  ? L('لا تسلّم الطرد ولا تأخذ نقودًا حتى يؤكد المكتب وصول التحويل. تتحدّث هذه الشاشة وحدها؛ أو اتصل بالمكتب.', "Don’t hand over the parcel or take cash until the office confirms the transfer. This screen updates by itself, or call the office.")
                  : L('لا تجمع نقودًا: الزبون يدفع بالتحويل.', 'Collect no cash: the recipient pays by transfer.')}
              </Txt>
            ) : null}
          </View>
        ) : (
          <Row gap={space.sm}>
            <Icon name="check" color={colors.brand} />
            <Txt>{L('مدفوع مسبقًا: لا تجمع أي نقود.', 'Prepaid: collect no cash.')}</Txt>
          </Row>
        )}
        {job.needsCode ? (
          <Field
            label={L('رمز الاستلام من الزبون (4 أرقام)', 'The recipient’s 4-digit code')}
            hint={L('اطلبه من الزبون؛ أرسله له التاجر.', 'Ask the recipient; the seller sent it to them.')}
            value={code}
            onChangeText={(t) => setCode(t.replace(/\D/g, '').slice(0, 4))}
            keyboardType="number-pad"
            maxLength={4}
            ltr
          />
        ) : null}
        <PhotoPicker uploads={uploads} cameraOnly hint={
            job.deliveryPhotoRequired
              ? L('صوّر الطرد عند التسليم، من الكاميرا فقط.', 'Photograph the parcel at handover, camera only.')
              : L('صورة التسليم اختيارية، من الكاميرا فقط.', 'A handover photo is optional, camera only.')
          } />
        {ready ? (
          <SwipeToConfirm
            label={busy ? L('لحظة…', 'One moment…') : L('اسحب: سلّمت الطرد', 'Swipe: delivered')}
            onConfirm={() => !busy && onDeliver({ photos: stepPhotos(uploads), cashConfirmed: cash, code: job.needsCode ? code : undefined })}
          />
        ) : (
          <Txt variant="small" tone="muted">
            {[
              transferWait ? L('تأكيد التحويل من المكتب', 'the office to confirm the transfer') : null,
              photoOk ? null : L('صورة التسليم', 'a delivery photo'),
              needsCash && !cash ? L('تأكيد النقود', 'the cash confirmed') : null,
              job.needsCode && code.length < 4 ? L('رمز الزبون', 'the recipient’s code') : null,
            ]
              .filter(Boolean)
              .join(lang === 'ar' ? '، ' : ', ')
              .replace(/^/, L('مطلوب: ', 'Still needed: '))}
          </Txt>
        )}
      </Card>
      <Button variant="ghost" icon="alert" title={L('لم أستطع التسليم', 'I couldn’t deliver')} onPress={() => setFailing(true)} />
    </>
  );
}

/** Minutes and seconds since a time, ticking. */
function useSince(iso: string | null) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  return iso ? Math.max(0, now - new Date(iso).getTime()) : 0;
}

function FailStep({ job, busy, onFail, onBack }: { job: DriverJobView; busy: boolean; onFail: (body: { reason: FailReason; note?: string; photos: StepPhotos }) => void; onBack: () => void }) {
  const { L } = useL();
  const { colors } = useTheme();
  const [reason, setReason] = useState<FailReason | null>(null);
  const [note, setNote] = useState('');
  const uploads = usePhotoUploads('attempt', 3);
  const waitedMs = useSince(job.arrivedDropAt);
  const waitMs = job.failRules.waitMinutes * 60_000;
  const needsWait = reason ? FAIL_REASONS_NEEDING_WAIT.includes(reason) : false;
  const callsOk = job.recipientCalls >= job.failRules.minCalls;
  const waitOk = waitedMs >= waitMs;
  const left = Math.max(0, waitMs - waitedMs);
  const mmss = `${Math.floor(left / 60_000)}:${String(Math.floor((left % 60_000) / 1000)).padStart(2, '0')}`;
  const ready = !!reason && (!needsWait || (callsOk && waitOk)) && hasPhotos(uploads) && (reason !== 'other' || note.trim().length > 2);

  const Check = ({ ok, text }: { ok: boolean; text: string }) => (
    <Row gap={space.sm}>
      <Icon name={ok ? 'check' : 'clock'} color={ok ? colors.brand : colors.warning} />
      <Txt style={{ flex: 1 }}>{text}</Txt>
    </Row>
  );

  return (
    <Card>
      <Txt variant="bodyStrong">{L('لماذا لم يتم التسليم؟', 'Why couldn’t you deliver?')}</Txt>
      <Row style={{ flexWrap: 'wrap' }}>
        {FAIL_REASONS.map((r) => (
          <Chip key={r} label={failReasonLabel(r, L)} selected={reason === r} onPress={() => setReason(r)} />
        ))}
      </Row>
      {needsWait ? (
        <View style={{ gap: space.sm }}>
          <Txt variant="small" tone="muted">
            {L('قبل الإلغاء نتأكد أنك حاولت:', 'Before giving up, we check you tried:')}
          </Txt>
          <Check
            ok={callsOk}
            text={L(
              `اتصلت بالزبون ${job.recipientCalls} من ${job.failRules.minCalls} مرات (من زر الاتصال أعلاه)`,
              `Called the recipient ${job.recipientCalls} of ${job.failRules.minCalls} times (with the call button above)`,
            )}
          />
          <Check
            ok={waitOk}
            text={waitOk ? L(`انتظرت ${job.failRules.waitMinutes} دقائق`, `Waited ${job.failRules.waitMinutes} minutes`) : L(`انتظر بعد ${mmss}`, `Wait ${mmss} more`)}
          />
        </View>
      ) : null}
      {reason ? (
        <>
          <Field label={L('ملاحظة (اختياري)', 'Note (optional)')} value={note} onChangeText={setNote} maxLength={300} />
          <PhotoPicker uploads={uploads} cameraOnly hint={L('صوّر المكان (الباب أو المبنى) من الكاميرا.', 'Photograph the place (the door or building) with the camera.')} />
        </>
      ) : null}
      <Button
        variant="danger"
        busy={busy}
        disabled={!ready}
        title={L('تأكيد: لم يتم التسليم', 'Confirm: not delivered')}
        onPress={() => reason && onFail({ reason, note: note.trim() || undefined, photos: stepPhotos(uploads) })}
      />
      <Button variant="ghost" title={L('رجوع للتسليم', 'Back to delivery')} onPress={onBack} />
    </Card>
  );
}

/* ---- After a failed delivery: back to the seller ---- */

function ReturnStep({ busy, onSubmit }: { busy: boolean; onSubmit: (p: StepPhotos) => void }) {
  const { L } = useL();
  const uploads = usePhotoUploads('return', 3);
  const ready = hasPhotos(uploads);
  return (
    <Card>
      <Txt variant="bodyStrong">{L('سلّم الطرد للتاجر', 'Hand the parcel back to the seller')}</Txt>
      <PhotoPicker uploads={uploads} cameraOnly hint={L('صوّر الطرد عند التاجر، من الكاميرا فقط.', 'Photograph the parcel at the seller, camera only.')} />
      {ready ? (
        <SwipeToConfirm label={busy ? L('لحظة…', 'One moment…') : L('اسحب: أرجعت الطرد', 'Swipe: parcel returned')} onConfirm={() => !busy && onSubmit(stepPhotos(uploads))} />
      ) : null}
      <WaitingPhotos uploads={uploads} />
    </Card>
  );
}

/* ---- Try at the door: the paid wait, then how it ended ---- */

function TryStep({
  job,
  busy,
  onStart,
  onOutcome,
}: {
  job: DriverJobView;
  busy: boolean;
  onStart: () => void;
  onOutcome: (body: { outcome: 'kept_all' | 'kept_some' | 'kept_none'; collected?: number; piecesBack?: number; photoIds?: string[] }) => void;
}) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const t = job.tryAtDoor!;
  const [now, setNow] = useState(Date.now());
  const [some, setSome] = useState(false);
  const [amount, setAmount] = useState('');
  const [pieces, setPieces] = useState('1');
  const uploads = usePhotoUploads('return', 3);
  useEffect(() => {
    if (!t.startedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [t.startedAt]);

  if (!t.startedAt) {
    return (
      <Card>
        <Txt variant="bodyStrong">{L(`الزبون يقدر يقيس: تنتظره ${t.minutes} دقائق`, `The customer may try it on: you wait ${t.minutes} minutes`)}</Txt>
        <Txt variant="small" tone="muted">{L('هذا الانتظار مدفوع من المتجر، وتأخذ نصيبك منه.', 'The shop pays for this wait, and you get your share.')}</Txt>
        <Button icon="play" busy={busy} title={L('بدأ القياس', 'Trying on started')} onPress={onStart} />
      </Card>
    );
  }

  const left = Math.max(0, new Date(t.startedAt).getTime() + t.minutes * 60_000 - now) / 1000;
  const clock = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
  const warn = left <= 60;
  const collected = Math.round(Number(amount.replace(',', '.')) * 1000);
  const someReady = amount.trim() !== '' && Number.isFinite(collected) && collected >= 0 && uploads.ids.length > 0 && !uploads.uploading;

  return (
    <Card>
      <View style={{ backgroundColor: warn ? colors.warningSoft : colors.brandSoft, borderRadius: radii.md, padding: space.md, alignItems: 'center' }} accessibilityLiveRegion="polite">
        <Txt variant="title">{clock}</Txt>
        <Txt variant="small">
          {left === 0 ? L('انتهى وقت القياس', 'Trying-on time is up') : warn ? L('باقي دقيقة واحدة', 'One minute left') : L('وقت القياس', 'Trying-on time')}
        </Txt>
      </View>
      {!some ? (
        <>
          <Button icon="check" busy={busy} title={L('أخذ كل شيء', 'Kept everything')} onPress={() => onOutcome({ outcome: 'kept_all' })} />
          <Button variant="secondary" icon="parcel" title={L('أخذ جزءًا', 'Kept some')} onPress={() => setSome(true)} />
          <Button variant="ghost" icon="undo" busy={busy} title={L('لم يأخذ شيئًا', 'Kept nothing')} onPress={() => onOutcome({ outcome: 'kept_none' })} />
        </>
      ) : (
        <>
          <Field
            label={L(`المبلغ الذي دفعه الزبون (من ${toLyd(job.cashToCollect)} د.ل)`, `Cash the customer paid (out of LYD ${toLyd(job.cashToCollect)})`)}
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
          />
          <Field label={L('كم قطعة ترجع للمتجر؟', 'How many pieces go back to the shop?')} value={pieces} onChangeText={setPieces} keyboardType="number-pad" />
          <PhotoPicker uploads={uploads} cameraOnly hint={L('صوّر ما يرجع للمتجر، من الكاميرا فقط.', 'Photograph what goes back to the shop, camera only.')} />
          <Button
            busy={busy}
            disabled={!someReady}
            title={L('تأكيد: أخذ جزءًا', 'Confirm: kept some')}
            onPress={() => onOutcome({ outcome: 'kept_some', collected, piecesBack: Math.max(1, Math.round(Number(pieces) || 1)), photoIds: uploads.ids })}
          />
          <Button variant="ghost" title={L('رجوع', 'Back')} onPress={() => setSome(false)} />
        </>
      )}
      <Txt variant="small" tone="muted">{lang === 'ar' ? 'بعد «أخذ جزءًا» أو «لم يأخذ شيئًا» ترجع القطع للمتجر بخطوة الإرجاع العادية.' : 'After “kept some” or “kept nothing”, bring the pieces back to the shop with the usual return step.'}</Txt>
    </Card>
  );
}

/* ---- The shop's handling rules, always in view ---- */

/** What to tell the driver at the door for each rule; the rest are about carrying. */
const DOOR_RULE: Partial<Record<HandlingOption, [string, string]>> = {
  no_open: ['الزبون يدفع قبل أن يفتح الطرد.', 'The customer pays before opening the parcel.'],
  inspect: ['اترك الزبون يفتح الطرد ويشوفه قبل أن يدفع.', 'Let the customer open and check the parcel before paying.'],
  no_try: ['القياس غير مسموح.', 'No trying on.'],
  try_on: ['الزبون يقدر يقيس عند الباب.', 'The customer may try it on at the door.'],
  high_value: ['قيمة عالية: لا تسلّم بدون رمز الاستلام.', 'High value: hand over only with the delivery code.'],
};

function HandlingBanner({ handling }: { handling: HandlingOption[] }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const door = handling.flatMap((h) => (DOOR_RULE[h] ? [DOOR_RULE[h]!] : []));
  return (
    <View style={{ backgroundColor: colors.warningSoft, borderRadius: radii.md, padding: space.md, gap: space.xs }} accessibilityRole="summary">
      <Row style={{ flexWrap: 'wrap' }} gap={space.sm}>
        {handling.map((h) => (
          <Txt key={h} variant="bodyStrong">
            {HANDLING_LABELS[h].icon} {HANDLING_LABELS[h][lang]}
          </Txt>
        ))}
      </Row>
      {door.map(([ar, en]) => (
        <Txt key={en} variant="small">
          {L(ar, en)}
        </Txt>
      ))}
    </View>
  );
}

/* ---- Before pickup only: give the order back ---- */

function ReleaseLink({ busy, onRelease }: { busy: boolean; onRelease: (body: { reason: ReleaseReason; photoIds: string[] }) => void }) {
  const { L } = useL();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<ReleaseReason | null>(null);
  const uploads = usePhotoUploads('pickup', 2);
  const packaging = reason === 'bad_packaging';
  if (!open) return <Button variant="ghost" icon="undo" title={L('لا أستطيع إكمال هذا الطلب', 'I can’t do this order')} onPress={() => setOpen(true)} />;
  return (
    <Card>
      <Txt variant="bodyStrong">{L('إرجاع الطلب', 'Give the order back')}</Txt>
      <Txt variant="small" tone="muted">
        {L('يذهب الطلب لسائق آخر. كثرة الإرجاع تُسجَّل في ملفك.', 'The order goes to another driver. Giving orders back often is recorded on your profile.')}
      </Txt>
      <Row style={{ flexWrap: 'wrap' }}>
        {RELEASE_REASONS.map((r) => (
          <Chip key={r} label={releaseReasonLabel(r, L)} selected={reason === r} onPress={() => setReason(r)} />
        ))}
      </Row>
      {packaging ? (
        <>
          <Txt variant="small">{L('صوّر التغليف ليرى التاجر المشكلة. لا يُحسب هذا عليك.', 'Photograph the packaging so the shop sees the problem. This does not count against you.')}</Txt>
          <PhotoPicker uploads={uploads} cameraOnly hint={L('من الكاميرا فقط.', 'Camera only.')} />
        </>
      ) : null}
      <Button
        variant="danger"
        busy={busy}
        disabled={!reason || (packaging && !uploads.ids.length)}
        title={L('أرجع الطلب', 'Give it back')}
        onPress={() => reason && onRelease({ reason, photoIds: packaging ? uploads.ids : [] })}
      />
      <Button variant="ghost" title={L('تراجع، سأكمله', 'Never mind, I’ll do it')} onPress={() => setOpen(false)} />
    </Card>
  );
}

/** The stops still ahead: the shop until pickup (and on a return), then the recipient. */
function jobPins(job: DriverJobView, L: (ar: string, en: string) => string): MapPin[] {
  const shop: MapPin = { lat: job.pickup.lat, lng: job.pickup.lng, kind: 'pickup', label: job.seller.shopName ?? L('التاجر', 'The seller') };
  const door: MapPin | null = job.drop.lat != null && job.drop.lng != null ? { lat: job.drop.lat, lng: job.drop.lng, kind: 'drop', label: job.recipient.name } : null;
  if (job.status === 'picked_up') return door ? [door] : [];
  if (job.status === 'failed') return [shop];
  return door ? [shop, door] : [shop];
}
