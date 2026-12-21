import { useEffect, useState } from 'react';
import { Alert, View } from 'react-native';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { errorMessage, formatLibyanPhone, HANDLING_LABELS, HANDLING_OPTIONS, handlingBlocked, type HandlingOption, type ShopHours } from '@wasly/shared';
import { Button, Card, Chip, Field, Icon, IconButton, Row, Screen, Section, StatusBadge, Toggle, TopBar, Txt, useTheme } from '../ds';
import { radii, space } from '../ds/tokens';
import { useL } from '../i18n';
import { featuresOf } from '../features';
import { inAppMap, PinMap, PinPicker } from '../pin-map';
import { PhotoPicker, usePhotoUploads } from '../photos';
import { PickupAddress, useLoad, useSellerApi } from './data';
import { zoneName } from './labels';

const DAYS: [string, string][] = [
  ['أحد', 'Sun'],
  ['اثنين', 'Mon'],
  ['ثلاثاء', 'Tue'],
  ['أربعاء', 'Wed'],
  ['خميس', 'Thu'],
  ['جمعة', 'Fri'],
  ['سبت', 'Sat'],
];
/** Saturday first, as the week runs in Libya. */
const WEEK = [6, 0, 1, 2, 3, 4, 5];
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/** "9" or "9:30" or "21:00" → "09:00", "09:30", "21:00"; anything else stays as typed so the check flags it. */
function tidyTime(t: string) {
  const m = t.trim().match(/^(\d{1,2})(?::(\d{2}))?$/);
  return m ? `${m[1].padStart(2, '0')}:${m[2] ?? '00'}` : t.trim();
}

/** The shop's saved pickup places (up to three): pick the default, edit, delete, add. */
export function SellerAddressesScreen() {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const sellerApi = useSellerApi();
  const list = useLoad(sellerApi.addresses);
  const profile = useLoad(sellerApi.profile);
  const { edit } = useLocalSearchParams<{ edit?: string }>();
  const [editing, setEditing] = useState<PickupAddress | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const limit = list.data?.[0]?.limit ?? 3;
  const full = (list.data?.length ?? 0) >= limit;

  // Opened from the new-order sheet to edit one address, or to add.
  useEffect(() => {
    if (!edit || !list.data || editing) return;
    setEditing(edit === 'new' ? (full ? null : 'new') : (list.data.find((a) => a.id === edit) ?? null));
  }, [edit, list.data]);

  if (editing) {
    return (
      <AddressEditor
        address={editing === 'new' ? null : editing}
        first={(list.data?.length ?? 0) === 0}
        handling={featuresOf(profile.data).handling}
        onDone={() => {
          setEditing(null);
          list.reload();
          if (edit) router.back();
        }}
      />
    );
  }

  return (
    <Screen>
      <TopBar title={L('عناويني', 'My addresses')} />
      <Txt tone="muted">
        {L(`احفظ حتى ${limit} أماكن استلام: المحل، المخزن، الفرع. الافتراضي يظهر أولًا في كل طلب.`, `Save up to ${limit} pickup places: the shop, the store room, a branch. The default shows first on every order.`)}
      </Txt>
      {list.data?.map((a) => (
        <Card key={a.id}>
          {inAppMap ? <PinMap pins={[{ lat: a.lat, lng: a.lng, kind: 'pickup', label: a.label }]} height={110} /> : null}
          <Row style={{ justifyContent: 'space-between', alignItems: 'flex-start' }}>
            <View style={{ flex: 1, gap: 2 }}>
              <Row>
                <Txt variant="bodyStrong">{a.label}</Txt>
                {a.isDefault ? <StatusBadge tone="info" label={L('الافتراضي', 'Default')} /> : null}
              </Row>
              <Txt variant="small" tone="muted">
                {[zoneName(a.zone, lang), a.building, a.details].filter(Boolean).join(' · ')}
              </Txt>
              {a.note ? <Txt variant="small">📝 {a.note}</Txt> : null}
              {a.phone ? <Txt variant="small" style={{ writingDirection: 'ltr', textAlign: 'auto' }}>☎ {formatLibyanPhone(a.phone)}</Txt> : null}
            </View>
            {a.storefront ? <Image source={{ uri: a.storefront.url }} style={{ width: 64, height: 64, borderRadius: radii.md }} accessibilityLabel={L('واجهة المحل', 'Storefront')} /> : null}
          </Row>
          <Row style={{ flexWrap: 'wrap' }}>
            <Button variant="secondary" icon="pin" title={L('تعديل', 'Edit')} onPress={() => setEditing(a)} />
            {!a.isDefault ? (
              <Button
                variant="secondary"
                icon="star"
                title={L('اجعله الافتراضي', 'Make default')}
                onPress={async () => {
                  setError(null);
                  await sellerApi.makeDefaultAddress(a.id).catch((e) => setError((e as { code?: string }).code ?? 'network'));
                  list.reload();
                }}
              />
            ) : null}
            <IconButton
              icon="close"
              tone="muted"
              label={L(`احذف ${a.label}`, `Delete ${a.label}`)}
              onPress={() =>
                Alert.alert(L(`حذف "${a.label}"؟`, `Delete "${a.label}"?`), undefined, [
                  { text: L('إلغاء', 'Cancel'), style: 'cancel' },
                  {
                    text: L('احذف', 'Delete'),
                    style: 'destructive',
                    onPress: async () => {
                      setError(null);
                      await sellerApi.deleteAddress(a.id).catch((e) => setError((e as { code?: string }).code ?? 'network'));
                      list.reload();
                    },
                  },
                ])
              }
            />
          </Row>
        </Card>
      ))}
      {error ? <Txt tone="danger">{errorMessage(lang, error)}</Txt> : null}
      <Button variant="accent" icon="plus" title={full ? L(`وصلت للحد (${limit})`, `At the limit (${limit})`) : L('أضف عنوانًا', 'Add an address')} onPress={() => setEditing('new')} disabled={full || !list.data} />
      {full ? (
        <Txt variant="small" tone="muted">
          <Icon name="help" size={14} color={colors.textMuted} /> {L('احذف عنوانًا أو عدّله لتضيف غيره.', 'Delete or edit one to add another.')}
        </Txt>
      ) : null}
    </Screen>
  );
}

/** Add or edit one address: the pin, the details the driver needs, the hours, the storefront photo. */
function AddressEditor({ address, first, handling: showHandling, onDone }: { address: PickupAddress | null; first: boolean; handling: boolean; onDone: () => void }) {
  const { L, lang } = useL();
  const sellerApi = useSellerApi();
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(address ? { lat: address.lat, lng: address.lng } : null);
  const [label, setLabel] = useState(address?.label ?? '');
  const [building, setBuilding] = useState(address?.building ?? '');
  const [details, setDetails] = useState(address?.details ?? '');
  const [note, setNote] = useState(address?.note ?? '');
  const [phone, setPhone] = useState(address?.phone ? formatLibyanPhone(address.phone) : '');
  const hours0 = address?.hours ?? [];
  const [useHours, setUseHours] = useState(hours0.length > 0);
  const [open, setOpen] = useState(hours0[0]?.open ?? '09:00');
  const [close, setClose] = useState(hours0[0]?.close ?? '22:00');
  const [days, setDays] = useState<number[]>(hours0.length ? [...new Set(hours0.map((h) => h.day))] : [6, 0, 1, 2, 3, 4]);
  const [handling, setHandling] = useState<HandlingOption[]>(address?.handling ?? []);
  const [isDefault, setIsDefault] = useState(address?.isDefault ?? first);
  const [keepStorefront, setKeepStorefront] = useState(!!address?.storefront);
  const storefront = usePhotoUploads('storefront', 1);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function locate() {
    setLocating(true);
    setError(null);
    try {
      const Location = await import('expo-location');
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) return setError('location_denied');
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setPoint({ lat: pos.coords.latitude, lng: pos.coords.longitude });
    } catch {
      setError('location_failed');
    } finally {
      setLocating(false);
    }
  }

  const timesOk = !useHours || (TIME.test(tidyTime(open)) && TIME.test(tidyTime(close)) && days.length > 0);

  async function save() {
    if (!point || !timesOk) return;
    setBusy(true);
    setError(null);
    const hours: ShopHours = useHours ? WEEK.filter((d) => days.includes(d)).map((day) => ({ day, open: tidyTime(open), close: tidyTime(close) })) : [];
    const storefrontPhotoId = storefront.ids[0] ?? (keepStorefront ? undefined : null);
    const body = {
      ...point,
      label: label.trim() || L('المحل', 'Shop'),
      details: details.trim() || undefined,
      building: building.trim() || null,
      note: note.trim() || null,
      phone: phone.trim() || null,
      hours,
      isDefault,
      ...(showHandling ? { handling } : {}),
      ...(storefrontPhotoId !== undefined ? { storefrontPhotoId } : {}),
    };
    try {
      if (address) await sellerApi.updateAddress(address.id, body);
      else await sellerApi.addAddress(body);
      onDone();
    } catch (e) {
      setError((e as { code?: string }).code ?? 'network');
    } finally {
      setBusy(false);
    }
  }

  const localError =
    error === 'location_denied'
      ? L('اسمح للتطبيق بمعرفة موقعك من الإعدادات، ثم حاول مجددًا.', 'Allow location for the app in settings, then try again.')
      : error === 'location_failed'
        ? L('تعذّر تحديد موقعك. تأكد أن الموقع مفعّل.', 'Couldn’t find your location. Check that location is on.')
        : error
          ? errorMessage(lang, error)
          : null;
  const blocked = handlingBlocked(handling);

  return (
    <Screen
      footer={
        <>
          {localError ? <Txt tone="danger">{localError}</Txt> : null}
          <Button variant="accent" icon="check" title={L('احفظ العنوان', 'Save the address')} onPress={save} busy={busy} disabled={!point || !timesOk || storefront.uploading} />
        </>
      }
    >
      <TopBar title={address ? L('تعديل العنوان', 'Edit address') : L('عنوان جديد', 'New address')} right={<IconButton icon="close" tone="muted" label={L('إلغاء', 'Cancel')} onPress={onDone} />} />

      <Section title={L('المكان', 'Place')}>
        <Button variant={point ? 'secondary' : 'primary'} icon="navigate" title={point ? L('استخدم موقعي الآن مرة أخرى', 'Use my location again') : L('استخدم موقعي الآن', 'Use my location now')} onPress={locate} busy={locating} />
        {point && inAppMap ? (
          <>
            <Txt variant="small" tone="muted">
              {L('حرّك الخريطة حتى يقع الدبوس على الباب بالضبط.', 'Move the map until the pin sits exactly on the door.')}
            </Txt>
            <PinPicker start={point} onChange={setPoint} label={L('اختر المكان على الخريطة', 'Choose the place on the map')} />
          </>
        ) : null}
        <Field label={L('الاسم', 'Name')} value={label} onChangeText={setLabel} placeholder={L('المحل، المخزن، الفرع', 'Shop, store room, branch')} />
        <Field label={L('العمارة أو المعلم', 'Building or landmark')} value={building} onChangeText={setBuilding} placeholder={L('عمارة الزهراء، مقابل المصرف', 'Al-Zahra building, opposite the bank')} />
        <Field label={L('تفاصيل (الدور، الباب)', 'Details (floor, door)')} value={details} onChangeText={setDetails} placeholder={L('الدور الثاني، الباب الأزرق', 'Second floor, blue door')} />
        {!first ? <Toggle label={L('اجعله الافتراضي', 'Make it the default')} value={isDefault} onChange={setIsDefault} /> : null}
      </Section>

      <Section title={L('للسائق', 'For the driver')}>
        <Field
          label={L('ملاحظة دائمة للسائق', 'Standing note for the driver')}
          value={note}
          onChangeText={setNote}
          placeholder={L('ادخل من الباب الخلفي، اسأل عن أحمد', 'Use the back door, ask for Ahmed')}
          multiline
        />
        <Field label={L('هاتف الفرع (اختياري)', 'Branch phone (optional)')} value={phone} onChangeText={setPhone} keyboardType="phone-pad" placeholder="091 234 5678" ltr />
        <Txt variant="label">{L('صورة الواجهة (اختياري)', 'Storefront photo (optional)')}</Txt>
        {keepStorefront && address?.storefront && !storefront.items.length ? (
          <Row>
            <Image source={{ uri: address.storefront.url }} style={{ width: 88, height: 88, borderRadius: radii.md }} accessibilityLabel={L('واجهة المحل', 'Storefront')} />
            <Button variant="secondary" icon="close" title={L('إزالة الصورة', 'Remove photo')} onPress={() => setKeepStorefront(false)} />
          </Row>
        ) : (
          <PhotoPicker uploads={storefront} hint={L('صورة واحدة لمدخل المحل تساعد السائق يعرفه من أول مرة.', 'One photo of the entrance helps a driver find it the first time.')} />
        )}
      </Section>

      <Section title={L('ساعات العمل', 'Opening hours')}>
        <Toggle
          label={L('حدد ساعات العمل', 'Set opening hours')}
          detail={L('الطلب وقت الإغلاق ينتظر حتى يفتح المحل.', 'An order made while closed waits until the shop opens.')}
          value={useHours}
          onChange={setUseHours}
        />
        {useHours ? (
          <>
            <Row gap={space.md} style={{ alignItems: 'flex-start' }}>
              <Field grow label={L('يفتح', 'Opens')} value={open} onChangeText={setOpen} onBlur={() => setOpen(tidyTime(open))} placeholder="09:00" keyboardType="numbers-and-punctuation" ltr />
              <Field grow label={L('يقفل', 'Closes')} value={close} onChangeText={setClose} onBlur={() => setClose(tidyTime(close))} placeholder="22:00" keyboardType="numbers-and-punctuation" ltr />
            </Row>
            <Txt variant="label">{L('أيام العمل', 'Open on')}</Txt>
            <Row style={{ flexWrap: 'wrap' }}>
              {WEEK.map((d) => (
                <Chip key={d} label={L(...DAYS[d])} selected={days.includes(d)} onPress={() => setDays(days.includes(d) ? days.filter((x) => x !== d) : [...days, d])} />
              ))}
            </Row>
            {!timesOk ? <Txt variant="small" tone="danger">{L('اكتب الوقت مثل 09:00 واختر يومًا واحدًا على الأقل.', 'Write times like 09:00 and pick at least one day.')}</Txt> : null}
            <Txt variant="small" tone="muted">{L('وقت الإقفال قبل الفتح يعني بعد منتصف الليل.', 'A close before the open means after midnight.')}</Txt>
          </>
        ) : null}
      </Section>

      {showHandling ? (
        <Section title={L('خيارات التعامل الافتراضية', 'Default handling')}>
          <Txt variant="small" tone="muted">{L('تُختار تلقائيًا في كل طلب من هذا العنوان، وتقدر تغيّرها في الطلب.', 'Ticked on every order from here; you can change them on the order.')}</Txt>
          <Row style={{ flexWrap: 'wrap' }}>
            {HANDLING_OPTIONS.filter((o) => !blocked.includes(o)).map((o) => (
              <Chip
                key={o}
                label={`${HANDLING_LABELS[o].icon} ${L(HANDLING_LABELS[o].ar, HANDLING_LABELS[o].en)}`}
                selected={handling.includes(o)}
                onPress={() => setHandling(handling.includes(o) ? handling.filter((x) => x !== o) : [...handling, o])}
              />
            ))}
          </Row>
        </Section>
      ) : null}
    </Screen>
  );
}
