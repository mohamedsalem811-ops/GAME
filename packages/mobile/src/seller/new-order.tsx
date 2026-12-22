import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { canPickContact, pickContact } from './contact-pick';
import {
  RecipientCheck,
  errorMessage,
  lyd,
  normalizeLibyanPhone,
  PARCEL_SIZES,
  parseChat,
  PaymentMethod,
  FeePayer,
  ParcelSize,
  QuoteRequest,
  QuoteResponse,
  LatLng,
  SavedCustomer,
  suggestVehicle,
  toLyd,
  VehicleType,
  HANDLING_LABELS,
  HANDLING_OPTIONS,
  HandlingOption,
  handlingBlocked,
  DRIVER_NOTE_CHIPS,
  ORDER_VOICE_MAX_SECONDS,
  windowLabel,
  type WindowChoice,
} from '@wasly/shared';
import { Button, Card, Chip, Field, Icon, Money, ParcelIcon, Row, Screen, Section, StatusBadge, Toggle, TopBar, Txt, useTheme } from '../ds';
import { space } from '../ds/tokens';
import { useL } from '../i18n';
import { useDebounced, useLoad, useSellerApi } from './data';
import { sizeLabel, vehicleIcon, vehicleLabel, zoneName } from './labels';
import { PhotoPicker, usePhotoUploads } from '../photos';
import { newRequestKey } from '../api';
import { RecordingBar, useVoiceRecorder, VoicePlayer } from '../voice';
import { TermsGate } from './terms';
import { inAppMap, PinPicker } from '../pin-map';
import { featuresOf } from '../features';
import { useAuth } from '../auth';
import { prefKey, readPref, usePref, writePref } from '../prefs';

/** When a closed shop opens, in Tripoli time: the weekday and the clock. */
function openingText(iso: string, lang: 'ar' | 'en') {
  return new Date(iso).toLocaleString(lang === 'ar' ? 'ar-LY' : 'en-GB', { timeZone: 'Africa/Tripoli', weekday: 'long', hour: 'numeric', minute: '2-digit' });
}
import { PickupCard } from './pickup-card';

const num = (s: string) => Number(s.replace(/[^\d.]/g, '')) || 0;

/** One screen from chat message to driver request, with a live price. */
export function SellerNewOrderScreen() {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const sellerApi = useSellerApi();
  const addresses = useLoad(sellerApi.addresses);
  const profile = useLoad(sellerApi.profile);
  const features = featuresOf(profile.data);
  const { user } = useAuth();
  // The short screen, unless this seller chose the full one in their account.
  const [fullForm] = usePref(prefKey('full_order', user?.id));
  const simple = features.simpleOrder && fullForm !== '1';
  /** "More options" is open. Always "open" on the full screen. */
  const [moreOpen, setMoreOpen] = useState(false);
  const more = !simple || moreOpen;
  const zones = useLoad(sellerApi.zones);
  const terms = useLoad(sellerApi.terms);
  const customers = useLoad(() => sellerApi.customers());
  // "Send again" opens this screen with the old order's id.
  // A message shared into the app from WhatsApp (or elsewhere) arrives as `shared`.
  const { again, shared } = useLocalSearchParams<{ again?: string; shared?: string }>();

  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [pickupId, setPickupId] = useState<string | null>(null);
  const [askRecipient, setAskRecipient] = useState(true);
  const [zoneId, setZoneId] = useState<string | null>(null);
  const [area, setArea] = useState('');
  const [landmark, setLandmark] = useState('');
  // The exact pin from this customer's last order, and whether to use it.
  const [savedPoint, setSavedPoint] = useState<LatLng | null>(null);
  const [samePin, setSamePin] = useState(false);
  // Where the saved pin came from: a past order, or a location link in the pasted chat.
  const [pinFrom, setPinFrom] = useState<'customer' | 'link' | 'map'>('customer');
  /** Choosing the drop-off on the map: where the map's pin is now. */
  const [picking, setPicking] = useState<LatLng | null>(null);
  const [linkState, setLinkState] = useState<'reading' | 'none' | null>(null);
  const [filled, setFilled] = useState<string | null>(null);
  const [size, setSize] = useState<ParcelSize>('shoebox');
  const [pieces, setPieces] = useState('1');
  const [weight, setWeight] = useState('');
  const [payment, setPayment] = useState<PaymentMethod>('cash');
  const [goods, setGoods] = useState('');
  /** The amount was copied from the last order: highlighted until the seller looks at it. */
  const [checkGoods, setCheckGoods] = useState(false);
  const [feePayer, setFeePayer] = useState<FeePayer>('recipient');
  const [vehicle, setVehicle] = useState<VehicleType | null>(null);
  const [notes, setNotes] = useState('');
  const [pasted, setPasted] = useState<'ok' | 'empty' | null>(null);
  const [contactNote, setContactNote] = useState<string | null>(null);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  // One order per visit to this screen, however many times a weak network makes the seller press.
  const orderKey = useRef(newRequestKey());
  const [error, setError] = useState<string | null>(null);
  /** The shop is closed: when it opens, so the seller can send it then. */
  const [closedUntil, setClosedUntil] = useState<string | null>(null);
  /** The parcel's handling rules; null until the pickup address's defaults are in. */
  const [handling, setHandling] = useState<HandlingOption[] | null>(null);
  /** A voice note for the driver, recorded here and sent once the order exists. */
  const [tryMinutes, setTryMinutes] = useState<5 | 10>(5);
  /** When the customer said they will be home (delivery windows). */
  const [win, setWin] = useState<WindowChoice>({ kind: 'now' });
  const [slotsOpen, setSlotsOpen] = useState(false);
  const [voiceNote, setVoiceNote] = useState<{ uri: string; seconds: number } | null>(null);
  const recorder = useVoiceRecorder(
    useCallback((uri: string, seconds: number) => setVoiceNote({ uri, seconds }), []),
    ORDER_VOICE_MAX_SECONDS,
  );

  const photos = usePhotoUploads('parcel');
  const [quote, setQuote] = useState<QuoteResponse | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  // Start from the default pickup place.
  useEffect(() => {
    if (!addresses.data?.length) return;
    // Keep the choice unless it was deleted (from the address sheet, or by the office).
    if (pickupId && addresses.data.some((a) => a.id === pickupId)) return;
    setPickupId((addresses.data.find((a) => a.isDefault) ?? addresses.data[0]).id);
  }, [addresses.data, pickupId]);

  // What stays the same from order to order for this shop. The payment method and the price are always asked.
  const lastKey = prefKey('last_order', user?.id);
  useEffect(() => {
    if (!simple || again) return;
    let live = true;
    void readPref(lastKey).then((raw) => {
      if (!live || !raw) return;
      try {
        const l = JSON.parse(raw) as { vehicle?: VehicleType | null; feePayer?: FeePayer; pieces?: string };
        if (l.vehicle) setVehicle(l.vehicle);
        if (l.feePayer) setFeePayer(l.feePayer);
        // A message shared into the app says how many pieces itself.
        if (l.pieces && !shared) setPieces(l.pieces);
      } catch {
        // An unreadable copy: start fresh.
      }
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [simple, lastKey]);

  // Each pickup place brings its own handling defaults.
  const windows = useLoad(() => (features.deliveryWindows && pickupId ? sellerApi.windows(pickupId) : Promise.resolve(null)), [pickupId, features.deliveryWindows]);
  const pickupHandling = addresses.data?.find((a) => a.id === pickupId)?.handling;
  useEffect(() => {
    setHandling(pickupHandling ?? []);
    setClosedUntil(null);
  }, [pickupId, pickupHandling]);

  function toggleHandling(h: HandlingOption) {
    setHandling((list) => {
      const now = list ?? [];
      // Choosing one drops the options it clashes with (no opening vs. inspect, and so on).
      return now.includes(h) ? now.filter((x) => x !== h) : [...now.filter((x) => !handlingBlocked([h]).includes(x)), h];
    });
  }

  function fillCustomer(c: Pick<SavedCustomer, 'name' | 'phone' | 'point' | 'zoneId' | 'area' | 'landmark'>) {
    setName(c.name);
    setPhone(c.phone.replace(/^\+218/, '0'));
    setZoneId(c.zoneId);
    setArea(c.area ?? '');
    setLandmark(c.landmark ?? '');
    setSavedPoint(c.point);
    setSamePin(!!c.point);
    setPinFrom('customer');
    if (c.point) setAskRecipient(false);
    setFilled(c.phone);
  }

  // Send again: the same customer, place and parcel; the seller checks the amount and sends.
  useEffect(() => {
    if (!again) return;
    let live = true;
    sellerApi
      .order(again)
      .then((o) => {
        if (!live) return;
        const point = o.drop.lat != null && o.drop.lng != null ? { lat: o.drop.lat, lng: o.drop.lng } : null;
        fillCustomer({ name: o.recipient.name, phone: o.recipient.phone, point, zoneId: o.drop.zone?.id ?? null, area: o.drop.area, landmark: o.drop.landmark });
        setSize(o.parcel.size);
        setPieces(String(o.parcel.pieces));
        setWeight(o.parcel.weightKg ? String(o.parcel.weightKg) : '');
        setPayment(o.paymentMethod);
        setGoods(o.goodsAmount ? String(toLyd(o.goodsAmount)) : '');
        setCheckGoods(o.goodsAmount > 0);
        setFeePayer(o.feePayer);
        setVehicle(o.vehicle);
        setNotes(o.notes ?? '');
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [again]);

  const usePin = samePin && !!savedPoint;
  // Typing part of a number shows matching past customers.
  const typed = phone.replace(/\D/g, '').replace(/^0/, '');
  const matches = typed.length >= 3 ? (customers.data ?? []).filter((c) => c.phone !== filled && c.phone.includes(typed)).slice(0, 3) : [];
  const recent = (customers.data ?? []).slice(0, 8);

  const pieceCount = Math.max(1, Math.round(num(pieces)));
  const weightKg = num(weight);
  const goodsAmount = payment === 'prepaid' ? 0 : lyd(num(goods));

  const request: QuoteRequest | null = useMemo(
    () =>
      pickupId
        ? {
            pickup: { addressId: pickupId },
            drop: usePin ? { point: savedPoint! } : { askRecipient, zoneId: zoneId ?? undefined },
            parcel: { size, pieces: pieceCount, weightKg },
            paymentMethod: payment,
            feePayer,
            goodsAmount,
          }
        : null,
    [pickupId, usePin, savedPoint, askRecipient, zoneId, size, pieceCount, weightKg, payment, feePayer, goodsAmount],
  );
  const debounced = useDebounced(request, 350);

  useEffect(() => {
    if (!debounced || (!debounced.drop.askRecipient && !debounced.drop.zoneId && !debounced.drop.point)) {
      setQuote(null);
      return;
    }
    let live = true;
    sellerApi
      .quote(debounced)
      .then((q) => {
        if (!live) return;
        setQuote(q);
        setQuoteError(null);
      })
      .catch((e: { code?: string }) => {
        if (!live) return;
        setQuote(null);
        setQuoteError(e.code ?? 'network');
      });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debounced]);

  // Follow the suggested vehicle until the seller picks one that still fits.
  const suggested = quote?.suggested ?? suggestVehicle(size, weightKg, pieceCount);
  const chosen = quote?.vehicles.find((v) => v.vehicle === (vehicle ?? suggested));
  const picked = chosen?.available ? chosen : quote?.vehicles.find((v) => v.vehicle === suggested);
  const q = picked?.quote ?? null;

  const phoneOk = !!normalizeLibyanPhone(phone);
  // Has this number refused deliveries before? Asked once the number is complete.
  const [risk, setRisk] = useState<RecipientCheck | null>(null);
  const e164 = normalizeLibyanPhone(phone);
  useEffect(() => {
    setRisk(null);
    if (!e164) return;
    let live = true;
    const t = setTimeout(() => {
      sellerApi.recipientCheck(e164).then((r) => live && setRisk(r), () => undefined);
    }, 400);
    return () => {
      live = false;
      clearTimeout(t);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e164]);
  const placeOk = usePin || askRecipient || !!zoneId;
  const noAddress = addresses.data && addresses.data.length === 0;

  function takeLinkPin(point: LatLng) {
    setSavedPoint(point);
    setSamePin(true);
    setPinFrom('link');
    setAskRecipient(false);
  }

  async function paste() {
    let text = '';
    try {
      text = await Clipboard.getStringAsync();
    } catch {
      text = '';
    }
    fill(text);
  }

  // The shared message fills the form once the areas are loaded (to match the area named in it).
  const sharedDone = useRef<string | null>(null);
  useEffect(() => {
    if (!shared || !zones.data || sharedDone.current === shared) return;
    sharedDone.current = shared;
    fill(shared);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shared, zones.data]);

  /** Fills the form from a chat message: name, phone, area, landmark, price, pieces, and a pin from a map link. */
  function fill(text: string) {
    const p = parseChat(text);
    setLinkState(null);
    if (p.point) takeLinkPin(p.point);
    else if (p.mapLink) {
      setLinkState('reading');
      sellerApi
        .mapLink(p.mapLink)
        .then((r) => {
          if (r.point) takeLinkPin(r.point);
          setLinkState(r.point ? null : 'none');
        })
        .catch(() => setLinkState('none'));
    }
    if (!p.recipientPhone && !p.recipientName && !p.point && !p.mapLink) {
      setPasted('empty');
      return;
    }
    if (p.recipientName) setName(p.recipientName);
    if (p.recipientPhone) setPhone(p.recipientPhone.replace(/^\+218/, '0'));
    if (p.landmark) setLandmark(p.landmark);
    if (p.area) {
      setArea(p.area);
      const match = zones.data?.find((z) => z.nameAr.includes(p.area!) || p.area!.includes(z.nameAr));
      if (match) setZoneId(match.id);
    }
    if (p.goodsLyd) setGoods(String(p.goodsLyd));
    if (p.pieces) setPieces(String(p.pieces));
    setPasted('ok');
  }

  /** A customer from the phone's contacts: the first Libyan mobile number they have. */
  async function fromContacts() {
    const c = await pickContact().catch(() => null);
    if (!c) return;
    const libyan = c.phones.map((n) => normalizeLibyanPhone(n)).find(Boolean);
    if (c.name) setName(c.name);
    if (libyan) {
      setPhone(libyan.replace(/^\+218/, '0'));
      setContactNote(null);
    } else setContactNote(L('لا يوجد رقم ليبي لهذا الاسم. اكتبه بيدك.', 'This contact has no Libyan number. Type it in.'));
  }

  async function submit(sendAtOpening = false) {
    setTried(true);
    setError(null);
    if (!phoneOk || !placeOk || !pickupId || !picked) return;
    if (photos.failed) {
      setError('photos_failed');
      setMoreOpen(true);
      return;
    }
    setBusy(true);
    try {
      const order = await sellerApi.createOrder({
        pickup: { addressId: pickupId },
        drop: usePin
          ? { point: savedPoint!, area: area.trim() || undefined, landmark: landmark.trim() || undefined }
          : { askRecipient, zoneId: zoneId ?? undefined, area: area.trim() || undefined, landmark: landmark.trim() || undefined },
        parcel: { size, pieces: pieceCount, weightKg },
        paymentMethod: payment,
        feePayer,
        goodsAmount,
        recipient: { name: name.trim() || L('الزبون', 'Customer'), phone },
        vehicle: picked.vehicle,
        notes: notes.trim() || undefined,
        photoIds: photos.ids,
        handling: features.handling ? (handling ?? undefined) : undefined,
        tryMinutes: features.handling && handling?.includes('try_on') ? tryMinutes : undefined,
        sendAtOpening: sendAtOpening || undefined,
        window: features.deliveryWindows && win.kind !== 'now' ? win : undefined,
      }, orderKey.current);
      writePref(lastKey, JSON.stringify({ vehicle, feePayer, pieces: String(pieceCount) }));
      // The order is made; a voice note that fails to upload can be recorded again on the order.
      if (voiceNote) await sellerApi.noteVoice(order.id, voiceNote.uri).catch(() => undefined);
      router.replace(`/orders/${order.id}` as never);
    } catch (e) {
      const code = (e as { code?: string }).code ?? 'network';
      // The terms changed while the form was open: show the terms card again.
      if (code === 'terms_needed') void terms.reload(true);
      if (code === 'shop_closed') {
        // Nothing was made: the next press is a new request.
        orderKey.current = newRequestKey();
        const opensAt = (e as { details?: { opensAt?: string | null } }).details?.opensAt ?? null;
        setClosedUntil(opensAt ?? '');
        return;
      }
      setError(code);
    } finally {
      setBusy(false);
    }
  }

  if (terms.data?.needed) {
    return (
      <Screen>
        <TopBar title={L('طلب جديد', 'New order')} home="/home" />
        <TermsGate
          status={terms.data}
          onAccepted={(s) => {
            terms.setData(s);
            setError(null);
          }}
        />
      </Screen>
    );
  }

  if (noAddress) {
    return (
      <Screen>
        <TopBar title={L('طلب جديد', 'New order')} home="/home" />
        <Card>
          <Txt variant="bodyStrong">{L('أضف مكان الاستلام أولًا', 'Add your pickup place first')}</Txt>
          <Txt tone="muted">{L('من أين يستلم السائق طلباتك؟ تضيفه مرة واحدة فقط.', 'Where should drivers pick up your orders? You add it once.')}</Txt>
          <Button icon="store" title={L('إلى متجري', 'Go to my shop')} onPress={() => router.replace('/account' as never)} />
        </Card>
      </Screen>
    );
  }

  const nameField = (
        <Field label={L('الاسم', 'Name')} value={name} onChangeText={setName} placeholder={L('الزبون', 'Customer')} />
  );
  const landmarkField = (
        <Field
          label={L('أقرب معلم', 'Nearest landmark')}
          value={landmark}
          onChangeText={setLandmark}
          placeholder={L('قرب جامع، مقابل صيدلية…', 'Near a mosque, opposite a pharmacy…')}
        />
  );
  const feePayerField = (
    <>
        <Txt variant="label">{L('من يدفع التوصيل؟', 'Who pays for delivery?')}</Txt>
        <Row accessibilityRole="radiogroup">
          <Chip label={L('الزبون', 'Customer')} selected={feePayer === 'recipient'} onPress={() => setFeePayer('recipient')} />
          <Chip label={L('أنا', 'Me')} selected={feePayer === 'seller'} onPress={() => setFeePayer('seller')} />
        </Row>
    </>
  );
  const parcelSection = (
      <Section title={L('الطرد', 'Parcel')}>
        <ScrollView style={{ flexGrow: 0 }} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }} accessibilityRole="radiogroup">
          {PARCEL_SIZES.map((s) => (
            <Chip key={s} label={sizeLabel(s, L)} selected={size === s} onPress={() => setSize(s)}>
              <ParcelIcon size={s} px={40} color={size === s ? colors.brand : colors.textMuted} fill={size === s ? colors.surface : colors.surfaceMuted} />
            </Chip>
          ))}
        </ScrollView>
        <Row gap={space.md} style={{ alignItems: 'flex-start' }}>
          <Field grow label={L('عدد القطع', 'Pieces')} value={pieces} onChangeText={setPieces} keyboardType="number-pad" ltr />
          <Field grow label={L('الوزن (كغ، اختياري)', 'Weight (kg, optional)')} value={weight} onChangeText={setWeight} keyboardType="numeric" placeholder="0" ltr />
        </Row>
        <Txt variant="label">{L('صور الطرد (اختياري، حتى 3)', 'Parcel photos (optional, up to 3)')}</Txt>
        <PhotoPicker uploads={photos} hint={L('يراها السائق قبل أن يقبل، فيعرف ما سيحمل.', 'The driver sees them before accepting, so they know what they will carry.')} />
        <Txt variant="label">{L('المركبة', 'Vehicle')}</Txt>
        <Row style={{ flexWrap: 'wrap' }} accessibilityRole="radiogroup">
          {(quote?.vehicles ?? []).map((v) => (
            <Chip
              key={v.vehicle}
              label={`${vehicleLabel(v.vehicle, L)}${v.quote ? ` · ${toLyd(v.quote.delivery)}` : ''}`}
              selected={picked?.vehicle === v.vehicle}
              onPress={() => v.available && setVehicle(v.vehicle)}
            >
              <View style={{ opacity: v.available ? 1 : 0.35 }}>
                <Icon name={vehicleIcon(v.vehicle)} color={picked?.vehicle === v.vehicle ? colors.brand : colors.textMuted} />
              </View>
            </Chip>
          ))}
        </Row>
      </Section>
  );
  const moneySection = (
      <Section title={L('الفلوس', 'Money')}>
        <Txt variant="label">{L('كيف يدفع الزبون ثمن البضاعة؟', 'How does the customer pay for the goods?')}</Txt>
        <Row style={{ flexWrap: 'wrap' }} accessibilityRole="radiogroup">
          <Chip label={L('نقدًا للسائق', 'Cash to the driver')} selected={payment === 'cash'} onPress={() => setPayment('cash')} />
          <Chip label={L('تحويل', 'Transfer')} selected={payment === 'transfer'} onPress={() => setPayment('transfer')} />
          <Chip label={L('دفع مسبقًا', 'Already paid')} selected={payment === 'prepaid'} onPress={() => setPayment('prepaid')} />
        </Row>
        {payment !== 'prepaid' ? (
          <>
            <Field
              label={L('ثمن البضاعة (د.ل)', 'Goods price (LYD)')}
              value={goods}
              onChangeText={(v) => {
                setGoods(v);
                setCheckGoods(false);
              }}
              onFocus={() => setCheckGoods(false)}
              keyboardType="numeric"
              placeholder="0"
              ltr
            />
            {checkGoods ? (
              <StatusBadge tone="waiting" label={L('المبلغ منسوخ من الطلب السابق: هل هو نفسه هذه المرة؟', 'Copied from the last order: is it the same this time?')} />
            ) : null}
          </>
        ) : null}
        {simple ? null : feePayerField}
        {q && q.discount > 0 ? <StatusBadge tone="done" label={L(`خصمك: ${toLyd(q.discount)} د.ل`, `Your discount: LYD ${toLyd(q.discount)}`)} /> : null}
        {q && q.codFee > 0 ? (
          <Txt variant="small" tone="muted">
            {L(`رسوم التحصيل ${toLyd(q.codFee)} د.ل تُخصم مما يصلك.`, `The LYD ${toLyd(q.codFee)} cash-collection fee comes out of what you receive.`)}
          </Txt>
        ) : null}
      </Section>
  );
  /** What "more options" holds now, so nothing is sent unseen. */
  const summary = [
    sizeLabel(size, L),
    L(pieceCount === 1 ? 'قطعة واحدة' : `${pieceCount} قطع`, `${pieceCount} piece${pieceCount === 1 ? '' : 's'}`),
    vehicleLabel(picked?.vehicle ?? suggested, L),
    feePayer === 'recipient' ? L('التوصيل على الزبون', 'customer pays delivery') : L('التوصيل عليك', 'you pay delivery'),
    name.trim() || null,
    landmark.trim() || null,
    photos.ids.length ? L(`${photos.ids.length} صور`, `${photos.ids.length} photo${photos.ids.length === 1 ? '' : 's'}`) : null,
    ...(features.handling ? (handling ?? []).map((h) => HANDLING_LABELS[h][lang]) : []),
    win.kind !== 'now' ? L('موعد محدد', 'delivery time set') : null,
    notes.trim() || voiceNote ? L('ملاحظة للسائق', 'note for the driver') : null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <Screen
      footer={
        <>
          {q ? (
            <>
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt variant="small" tone="muted">
                  {L('التوصيل', 'Delivery')} · {feePayer === 'recipient' ? L('يدفعه الزبون', 'customer pays') : L('تدفعه أنت', 'you pay')}
                  {!quote?.dropZone ? ` · ${L('تقديري', 'estimate')}` : ''}
                </Txt>
                <Money amount={toLyd(q.delivery)} lang={lang} variant="bodyStrong" />
              </Row>
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt variant="small" tone="muted">
                  {L('يجمع السائق من الزبون', 'Driver collects at the door')}
                </Txt>
                <Money amount={toLyd(q.driverCollects)} lang={lang} variant="bodyStrong" />
              </Row>
              <Row style={{ justifyContent: 'space-between' }}>
                <Txt variant="bodyStrong">{L('يصلك', 'You receive')}</Txt>
                <Money amount={toLyd(q.sellerReceives)} lang={lang} variant="bodyStrong" tone="brand" />
              </Row>
            </>
          ) : quoteError ? (
            <Txt tone="danger" accessibilityLiveRegion="polite">
              {errorMessage(lang, quoteError)}
            </Txt>
          ) : (
            // Why the button below can't be pressed yet.
            <Txt variant="small" tone="muted" accessibilityLiveRegion="polite">
              {!placeOk
                ? L('اختر منطقة التوصيل، أو اطلب من الزبون تحديد موقعه، لنعرض السعر.', 'Choose the delivery area, or ask the customer for their pin, to see the price.')
                : L('نحسب السعر…', 'Working out the price…')}
            </Txt>
          )}
          {closedUntil !== null ? (
            <Card>
              <Row gap={space.sm}>
                <Icon name="clock" color={colors.warning} />
                <Txt variant="bodyStrong" style={{ flex: 1 }}>
                  {closedUntil
                    ? L(`المحل مقفل الآن. يفتح ${openingText(closedUntil, 'ar')}.`, `The shop is closed now. It opens ${openingText(closedUntil, 'en')}.`)
                    : L('المحل مقفل الآن.', 'The shop is closed now.')}
                </Txt>
              </Row>
              <Txt variant="small" tone="muted">
                {L('نحفظ الطلب ونبحث عن سائق قبل الفتح بدقائق.', 'We keep the order and look for a driver a few minutes before you open.')}
              </Txt>
              {closedUntil ? <Button icon="clock" title={L('نرسله وقت الفتح', 'Send it when we open')} busy={busy} onPress={() => void submit(true)} /> : null}
              <Button variant="ghost" title={L('غيّر مكان الاستلام', 'Change the pickup place')} onPress={() => setClosedUntil(null)} />
            </Card>
          ) : null}
          {error ? (
            <Txt tone="danger" accessibilityLiveRegion="polite">
              {error === 'photos_failed'
                ? L('صورة لم تُرفع. أعد رفعها أو احذفها.', 'A photo did not upload. Retry it or remove it.')
                : errorMessage(lang, error)}
            </Txt>
          ) : null}
          <Button
            variant="accent"
            large
            icon={vehicleIcon(picked?.vehicle ?? suggested)}
            title={photos.uploading ? L('ننتظر رفع الصور…', 'Waiting for the photos…') : L('اطلب سائق', 'Get a driver')}
            onPress={submit}
            busy={busy}
            disabled={!q || photos.uploading}
          />
        </>
      }
    >
      <TopBar title={L('طلب جديد', 'New order')} home="/home" />

      {features.shopAddresses && addresses.data && addresses.data.length > (more ? 0 : 1) ? (
        <PickupCard addresses={addresses.data} selectedId={pickupId} onSelect={setPickupId} onChanged={() => addresses.reload(true)} />
      ) : null}

      <Card style={{ backgroundColor: colors.brandSoft, borderColor: colors.brandSoft }}>
        {simple ? null : (
          <>
        <Txt variant="bodyStrong">{L('الطلب في محادثة واتساب أو ماسنجر؟', 'Order in a WhatsApp or Messenger chat?')}</Txt>
        <Txt variant="small" tone="muted">
          {L('انسخ رسالة الزبون أو موقعه ثم اضغط هنا. نملأ الرقم والاسم والمكان والمبلغ، والدبوس من رابط الموقع.', 'Copy the customer’s message or location, then tap here. We fill the number, name, place and amount, and the pin from a location link.')}
        </Txt>
          </>
        )}
        <Button variant="primary" icon="paste" title={L('الصق من المحادثة', 'Paste from chat')} onPress={paste} />
        {pasted === 'ok' ? <StatusBadge tone="done" label={L('تمت التعبئة، راجعها', 'Filled in: check it')} /> : null}
        {linkState === 'reading' ? <StatusBadge tone="waiting" label={L('نقرأ رابط الموقع…', 'Reading the location link…')} /> : null}
        {linkState === 'none' ? <StatusBadge tone="problem" label={L('لم نجد دبوسًا في رابط الموقع: اطلب موقعه', 'No pin in that location link: ask for their location')} /> : null}
        {pasted === 'empty' ? <StatusBadge tone="problem" label={L('لم نجد رقم هاتف في المنسوخ', 'No phone number in what you copied')} /> : null}
      </Card>

      <Section title={L('إلى من؟', 'To whom?')}>
        {recent.length && !filled ? (
          <>
            <Txt variant="label">{L('زبائنك', 'Your customers')}</Txt>
            <ScrollView style={{ flexGrow: 0 }} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
              {recent.map((c) => (
                <Chip key={c.phone} label={c.name} selected={false} onPress={() => fillCustomer(c)}>
                  <Icon name={c.point ? 'pin' : 'user'} color={colors.textMuted} />
                </Chip>
              ))}
            </ScrollView>
          </>
        ) : null}
        <Field
          label={L('رقم هاتف الزبون', 'Customer’s phone')}
          value={phone}
          onChangeText={(v) => {
            setPhone(v);
            // A different number is a different customer: forget the saved pin.
            if (filled && normalizeLibyanPhone(v) !== filled) {
              setFilled(null);
              setSavedPoint(null);
              setSamePin(false);
            }
          }}
          keyboardType="phone-pad"
          placeholder="091 234 5678"
          ltr
          hint={tried && !phoneOk ? L('اكتب رقمًا ليبيًا صحيحًا، مثل 0912345678', 'Enter a valid Libyan number, like 0912345678') : undefined}
        />
        {canPickContact ? <Button variant="secondary" icon="user" title={L('اختر من جهات الاتصال', 'Pick from contacts')} onPress={fromContacts} /> : null}
        {contactNote ? <Txt variant="small" tone="danger">{contactNote}</Txt> : null}
        {risk?.warn ? (
          <Card>
            <StatusBadge tone="problem" label={L('انتبه لهذا الرقم', 'Careful with this number')} />
            <Txt>
              {risk.refused
                ? L(
                    `رفض هذا الرقم استلام ${risk.refused === 1 ? 'طلب' : `${risk.refused} طلبات`} على وصّلي في آخر 6 أشهر.`,
                    `This number refused ${risk.refused === 1 ? 'a delivery' : `${risk.refused} deliveries`} on Wasly in the last 6 months.`,
                  )
                : L(`تعذّر التسليم لهذا الرقم ${risk.failed} مرات في آخر 6 أشهر.`, `Deliveries to this number failed ${risk.failed} times in the last 6 months.`)}
            </Txt>
            <Txt tone="muted">{L('اتصل به قبل الإرسال، أو اطلب الدفع مقدّمًا بالتحويل.', 'Call them before sending, or ask them to pay first by bank transfer.')}</Txt>
          </Card>
        ) : null}
        {risk?.place ? (
          <Card>
            <Txt variant="bodyStrong">
              {L(`📍 موقع محفوظ — ${risk.place.area ?? 'طرابلس'}`, `📍 Saved place — ${risk.place.area ?? 'Tripoli'}`)}
              {risk.place.verified ? L(' · ✓ مؤكد', ' · ✓ confirmed') : ''}
            </Txt>
            <Txt tone="muted">
              {risk.place.count > 1
                ? L('عنده أكثر من مكان محفوظ: نرسل له رسالة يختار بلمسة.', 'They have more than one saved place: we text them to pick with one tap.')
                : L('لو طلب منك قبل، يمشي الطلب لمكانه المحفوظ مباشرة. لو لا، نرسل له رسالة يأكد بلمسة.', 'If they have ordered from you before, it goes straight to their saved place. If not, we text them to confirm with one tap.')}
            </Txt>
          </Card>
        ) : null}
        {matches.map((c) => (
          <Button
            key={c.phone}
            variant="ghost"
            icon={c.point ? 'pin' : 'user'}
            title={`${c.name} · ${c.phone.replace(/^\+218/, '0')}`}
            hint={L(`${c.orders} طلب سابق${c.point ? ' · موقعه محفوظ' : ''}`, `${c.orders} past order${c.orders === 1 ? '' : 's'}${c.point ? ' · pin saved' : ''}`)}
            onPress={() => fillCustomer(c)}
          />
        ))}
        {simple ? null : nameField}
        {filled ? (
          <StatusBadge tone="done" label={again ? L('نفس الطلب السابق: راجع المبلغ وأرسل', 'Same as last time: check the amount and send') : L('من زبائنك السابقين', 'One of your past customers')} />
        ) : null}
      </Section>

      <Section title={L('إلى أين؟', 'Where to?')}>
        {savedPoint ? (
          <Toggle
            label={
              pinFrom === 'link'
                ? L('الموقع من الرابط', 'The location from the link')
                : pinFrom === 'map'
                  ? L('المكان الذي اخترته على الخريطة', 'The place you chose on the map')
                  : L('نفس المكان السابق', 'Same place as last time')
            }
            detail={
              pinFrom === 'map'
                ? L('نستعمل هذا الدبوس، لا حاجة لطلب موقعه.', 'We use this pin, no need to ask for their location.')
                : pinFrom === 'link'
                ? L('الزبون أرسل موقعه في المحادثة: نستعمل الدبوس الدقيق، لا حاجة لطلبه.', 'The customer sent their location in the chat: we use that exact pin, no need to ask.')
                : L('الدبوس الدقيق من طلبه الأخير. لا حاجة لطلب موقعه مرة أخرى.', 'The exact pin from their last order. No need to ask again.')
            }
            value={samePin}
            onChange={setSamePin}
          />
        ) : null}
        {!usePin && inAppMap ? (
          picking ? (
            <>
              <Txt variant="small" tone="muted">
                {L('حرّك الخريطة حتى يقع الدبوس على مكان الزبون.', 'Move the map until the pin sits on the customer’s place.')}
              </Txt>
              <PinPicker start={picking} onChange={setPicking} label={L('اختر مكان التسليم على الخريطة', 'Choose the drop-off on the map')} />
              <Row>
                <View style={{ flex: 1 }}>
                  <Button variant="secondary" title={L('إلغاء', 'Cancel')} onPress={() => setPicking(null)} />
                </View>
                <View style={{ flex: 1 }}>
                  <Button
                    variant="primary"
                    icon="check"
                    title={L('استخدم هذا الدبوس', 'Use this pin')}
                    onPress={() => {
                      setSavedPoint(picking);
                      setSamePin(true);
                      setPinFrom('map');
                      setAskRecipient(false);
                      setPicking(null);
                    }}
                  />
                </View>
              </Row>
            </>
          ) : (
            <Button
              variant="secondary"
              icon="pin"
              title={L('اختر المكان على الخريطة', 'Choose the place on the map')}
              onPress={() => {
                const shop = addresses.data?.find((a) => a.id === pickupId);
                setPicking(savedPoint ?? (shop ? { lat: shop.lat, lng: shop.lng } : { lat: 32.8872, lng: 13.1913 }));
              }}
            />
          )
        ) : null}
        {usePin ? null : (
          <>
        <Toggle
          label={L('اطلب من الزبون تحديد موقعه', 'Ask the customer for their location')}
          detail={L('نعطيك رابطًا ترسله له، يضع فيه الدبوس على الخريطة.', 'You get a link to send them; they drop a pin on the map.')}
          value={askRecipient}
          onChange={setAskRecipient}
        />
        <Txt variant="label">
          {askRecipient ? L('المنطقة (اختياري، لسعر أدق)', 'Area (optional, for an exact price)') : L('المنطقة', 'Area')}
        </Txt>
        <ScrollView style={{ flexGrow: 0 }} horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }} accessibilityRole="radiogroup">
          {zones.data?.map((z) => (
            <Chip key={z.id} label={zoneName(z, lang)} selected={zoneId === z.id} onPress={() => setZoneId(zoneId === z.id ? null : z.id)} />
          ))}
        </ScrollView>
        {tried && !placeOk ? (
          <Txt variant="label" tone="danger">
            {L('اختر المنطقة، أو اطلب الموقع من الزبون', 'Pick the area, or ask the customer for their location')}
          </Txt>
        ) : null}
          </>
        )}
        {simple ? null : landmarkField}
      </Section>

      {!features.shopAddresses && addresses.data && addresses.data.length > 1 ? (
        <Section title={L('من أين؟', 'From where?')}>
          <Row style={{ flexWrap: 'wrap' }} accessibilityRole="radiogroup">
            {addresses.data.map((a) => (
              <Chip key={a.id} label={a.label} selected={pickupId === a.id} onPress={() => setPickupId(a.id)} />
            ))}
          </Row>
        </Section>
      ) : null}

      {simple ? moneySection : parcelSection}
      {simple ? (
        <Card
          onPress={() => setMoreOpen((v) => !v)}
          label={`${moreOpen ? L('إخفاء الخيارات', 'Hide options') : L('خيارات أكثر', 'More options')}. ${summary}`}
        >
          <Row>
            <View style={{ flex: 1 }}>
              <Txt variant="bodyStrong">{moreOpen ? L('إخفاء الخيارات', 'Hide options') : L('خيارات أكثر', 'More options')}</Txt>
              <Txt variant="small" tone="muted">{summary}</Txt>
            </View>
            <Icon name={moreOpen ? 'close' : 'plus'} color={colors.brand} />
          </Row>
        </Card>
      ) : null}
      {simple && moreOpen ? (
        <>
          {parcelSection}
          <Section title={L('التوصيل والعنوان', 'Delivery and address')}>
            {feePayerField}
            {nameField}
            {landmarkField}
          </Section>
        </>
      ) : null}
      {simple ? null : moneySection}

      {more ? (
        <>
      {features.handling ? (
        <Section title={L('تعليمات الطرد', 'Handling')}>
          <Row style={{ flexWrap: 'wrap' }}>
            {HANDLING_OPTIONS.filter((h) => h !== 'try_on' || features.tryAtDoor).map((h) => {
              const chosen = (handling ?? []).includes(h);
              return <Chip key={h} label={`${HANDLING_LABELS[h].icon} ${HANDLING_LABELS[h][lang]}`} selected={chosen} onPress={() => toggleHandling(h)} />;
            })}
          </Row>
          {handling?.includes('try_on') && features.tryAtDoor ? (
            <View style={{ gap: space.xs }}>
              <Txt variant="label">{L('كم ينتظر السائق وقت القياس؟', 'How long does the driver wait while they try it on?')}</Txt>
              <Row accessibilityRole="radiogroup">
                {([5, 10] as const).map((m) => (
                  <Chip
                    key={m}
                    label={
                      profile.data?.tryFees
                        ? L(`${m} دقائق · ${toLyd(profile.data.tryFees[m])} د.ل`, `${m} min · LYD ${toLyd(profile.data.tryFees[m])}`)
                        : L(`${m} دقائق`, `${m} min`)
                    }
                    selected={tryMinutes === m}
                    onPress={() => setTryMinutes(m)}
                  />
                ))}
              </Row>
              <Txt variant="small" tone="muted">
                {payment === 'cash'
                  ? L('الرسوم تُخصم مما يصلك. إن أخذ الزبون جزءًا فقط، يدفع ثمنه والسائق يرجع لك الباقي.', 'The fee comes out of what you receive. If the customer keeps only part, they pay for it and the driver brings the rest back.')
                  : L('القياس عند الباب للدفع نقدًا فقط.', 'Trying on at the door is for cash orders only.')}
              </Txt>
            </View>
          ) : null}
          <Txt variant="small" tone="muted">
            {L('يراها السائق والزبون. الاختيارات تأتي من عنوان الاستلام، وتقدر تغيّرها لهذا الطلب.', 'The driver and the customer see these. They come from the pickup address; change them for this order if needed.')}
          </Txt>
        </Section>
      ) : null}

      {features.deliveryWindows && windows.data && windows.data.options.length ? (
        <Section title={L('متى يكون الزبون موجود؟', 'When will the customer be home?')}>
          <Row style={{ flexWrap: 'wrap' }} accessibilityRole="radiogroup">
            <Chip label={L('الآن', 'Now')} selected={win.kind === 'now'} onPress={() => { setWin({ kind: 'now' }); setSlotsOpen(false); }} />
            {windows.data.options.map((w) => (
              <Chip
                key={w.kind}
                label={windowLabel(w, lang)}
                selected={win.kind === w.kind}
                onPress={() => { setWin({ kind: w.kind }); setSlotsOpen(false); }}
              />
            ))}
            {windows.data.slots.length ? <Chip label={L('وقت محدد', 'Set time')} selected={win.kind === 'slot'} onPress={() => setSlotsOpen((v) => !v)} /> : null}
          </Row>
          {slotsOpen ? (
            <Row style={{ flexWrap: 'wrap' }}>
              {windows.data.slots.map((w) => (
                <Chip key={w.start} label={windowLabel(w, lang)} selected={win.kind === 'slot' && win.start === w.start} onPress={() => setWin({ kind: 'slot', start: w.start })} />
              ))}
            </Row>
          ) : null}
          <Txt variant="small" tone="muted">
            {L(
              `نبدأ ندوّر على سائق قبل الموعد بشوية، وما يطلعش قبلها. الزبون يقدر يغيّره من رابطه.`,
              'We look for a driver a little before the time, not earlier. The customer can change it from their link.',
            )}
          </Txt>
        </Section>
      ) : null}

      <Field label={L('ملاحظة للسائق (اختياري)', 'Note for the driver (optional)')} value={notes} onChangeText={setNotes} multiline />
      {features.driverNotes ? (
        <>
          <Row style={{ flexWrap: 'wrap' }}>
            {DRIVER_NOTE_CHIPS.map((c) => {
              const text = c[lang];
              const has = notes.includes(text);
              return (
                <Chip
                  key={c.en}
                  label={text}
                  selected={has}
                  onPress={() =>
                    setNotes((n) =>
                      has
                        ? n.replace(text, '').replace(/^[\s،,.]+|[\s،,.]+$/g, '').replace(/[،,]\s*[،,]/g, '،')
                        : [n.trim(), text].filter(Boolean).join(lang === 'ar' ? '، ' : ', ').slice(0, 300),
                    )
                  }
                />
              );
            })}
          </Row>
          {recorder.recording ? (
            <RecordingBar seconds={recorder.seconds} max={ORDER_VOICE_MAX_SECONDS} onCancel={recorder.cancel} onSend={recorder.send} />
          ) : voiceNote ? (
            <Row gap={space.sm}>
              <View style={{ flex: 1 }}>
                <VoicePlayer voice={{ url: voiceNote.uri, seconds: voiceNote.seconds }} />
              </View>
              <Button variant="ghost" icon="close" title={L('احذفها', 'Remove')} onPress={() => setVoiceNote(null)} />
            </Row>
          ) : (
            <Button variant="secondary" icon="mic" title={L('ملاحظة صوتية للسائق (20 ثانية)', 'Voice note for the driver (20 seconds)')} onPress={() => void recorder.start()} />
          )}
          {recorder.error ? (
            <Txt tone="danger" variant="small">
              {recorder.error === 'mic_denied' ? L('اسمح للتطبيق باستخدام الميكروفون من الإعدادات.', 'Allow the app to use the microphone in Settings.') : L('تعذّر التسجيل. جرّب مرة ثانية.', 'Could not record. Try again.')}
            </Txt>
          ) : null}
        </>
      ) : null}
        </>
      ) : null}
    </Screen>
  );
}
