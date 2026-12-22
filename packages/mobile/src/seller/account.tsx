import { SignInSettings } from '../screens/sign-in-settings';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { errorMessage, SELLER_TYPES } from '@wasly/shared';
import { Button, Card, Chip, Field, Icon, IconButton, Row, Screen, Section, StatusBadge, Toggle, TopBar, Txt, useTheme } from '../ds';
import { useAuth } from '../auth';
import { useL } from '../i18n';
import { SellerProfile, useLoad, useSellerApi } from './data';
import { zoneName } from './labels';
import { AccountPrivacy } from '../account-privacy';
import { inAppMap, PinPicker } from '../pin-map';
import { featuresOf } from '../features';
import { prefKey, usePref } from '../prefs';

type SellerType = (typeof SELLER_TYPES)[number];

/** Shop details and pickup places: what the seller sets once. */
export function SellerAccountScreen() {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const { user } = useAuth();
  const sellerApi = useSellerApi();
  const profile = useLoad(sellerApi.profile);
  const addresses = useLoad(sellerApi.addresses);

  const [fullForm, setFullForm] = usePref(prefKey('full_order', user?.id));

  const [name, setName] = useState('');
  const [shopName, setShopName] = useState('');
  const [sellerType, setSellerType] = useState<SellerType | null>(null);
  const [pageUrl, setPageUrl] = useState('');
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const p: SellerProfile | null = profile.data;
    if (!p) return;
    setName((v) => v || p.name || '');
    setShopName((v) => v || p.shopName || '');
    setSellerType((v) => v ?? p.sellerType);
    setPageUrl((v) => v || p.pageUrl || '');
  }, [profile.data]);

  async function saveProfile() {
    setBusy(true);
    setError(null);
    try {
      profile.setData(
        await sellerApi.updateProfile({
          name: name.trim() || undefined,
          shopName: shopName.trim() || undefined,
          sellerType: sellerType ?? undefined,
          pageUrl: pageUrl.trim(),
        }),
      );
      setSaved(true);
    } catch (e) {
      setError((e as { code?: string }).code ?? 'network');
    } finally {
      setBusy(false);
    }
  }

  const types: { v: SellerType; ar: string; en: string }[] = [
    { v: 'shop', ar: 'محل', en: 'Shop' },
    { v: 'social', ar: 'صفحة على السوشيال', en: 'Social media page' },
    { v: 'individual', ar: 'شخص', en: 'Individual' },
  ];
  const ready = profile.data?.complete && (addresses.data?.length ?? 0) > 0;

  return (
    <Screen
      footer={
        ready ? (
          <Button variant="accent" large icon="plus" title={L('طلب جديد', 'New order')} onPress={() => router.replace('/orders/new' as never)} />
        ) : undefined
      }
    >
      <TopBar title={L('متجري', 'My shop')} home="/home" />
      {user ? (
        <Txt tone="muted" style={{ writingDirection: 'ltr', textAlign: lang === 'ar' ? 'right' : 'left' }}>
          {user.phone}
        </Txt>
      ) : null}

      <SignInSettings />

      <Section title={L('بياناتك', 'Your details')}>
        <Field label={L('اسمك', 'Your name')} value={name} onChangeText={(v) => (setName(v), setSaved(false))} />
        <Field label={L('اسم المتجر أو الصفحة', 'Shop or page name')} value={shopName} onChangeText={(v) => (setShopName(v), setSaved(false))} />
        <Txt variant="label">{L('نوع البيع', 'How you sell')}</Txt>
        <Row style={{ flexWrap: 'wrap' }} accessibilityRole="radiogroup">
          {types.map((t) => (
            <Chip key={t.v} label={L(t.ar, t.en)} selected={sellerType === t.v} onPress={() => (setSellerType(t.v), setSaved(false))} />
          ))}
        </Row>
        <Field
          label={L('رابط الصفحة (اختياري)', 'Page link (optional)')}
          value={pageUrl}
          onChangeText={(v) => (setPageUrl(v), setSaved(false))}
          autoCapitalize="none"
          keyboardType="url"
          placeholder="facebook.com/…"
          ltr
        />
        {error ? <Txt tone="danger">{errorMessage(lang, error)}</Txt> : null}
        {saved ? <StatusBadge tone="done" label={L('تم الحفظ', 'Saved')} /> : null}
        <Button variant="primary" icon="check" title={L('احفظ', 'Save')} onPress={saveProfile} busy={busy} disabled={!name.trim() || !shopName.trim()} />
      </Section>

      <Section title={L('أماكن الاستلام', 'Pickup places')} count={addresses.data?.length}>
        <Txt variant="small" tone="muted">
          {L('من هنا يستلم السائق طلباتك. الأول هو الافتراضي.', 'Drivers pick up your orders here. The default one is used first.')}
        </Txt>
        {addresses.data?.map((a) => (
          <Card key={a.id}>
            <Row style={{ justifyContent: 'space-between' }}>
              <Row style={{ flex: 1 }}>
                <Icon name="pin" color={colors.brand} />
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyStrong">{a.label}</Txt>
                  <Txt variant="small" tone="muted">
                    {[zoneName(a.zone, lang), a.details].filter(Boolean).join(' · ')}
                  </Txt>
                </View>
              </Row>
              {a.isDefault ? <StatusBadge tone="info" label={L('الافتراضي', 'Default')} /> : null}
              <IconButton
                icon="close"
                tone="muted"
                label={L(`احذف ${a.label}`, `Delete ${a.label}`)}
                onPress={async () => {
                  await sellerApi.deleteAddress(a.id).catch(() => undefined);
                  addresses.reload();
                }}
              />
            </Row>
          </Card>
        ))}
        {featuresOf(profile.data).shopAddresses ? (
          <Button variant="secondary" icon="store" title={L('إدارة عناويني', 'Manage my addresses')} onPress={() => router.push('/addresses' as never)} />
        ) : (
          <NewAddress first={(addresses.data?.length ?? 0) === 0} onSaved={() => addresses.reload()} />
        )}
      </Section>

      {featuresOf(profile.data).simpleOrder ? (
        <Section title={L('شاشة الطلب الجديد', 'New order screen')}>
          <Toggle
            label={L('أظهر كل الخيارات دائمًا', 'Always show every option')}
            detail={L('بدونها: الهاتف والمكان والفلوس، والباقي تحت «خيارات أكثر».', 'Without it: phone, place and money, with the rest under “More options”.')}
            value={fullForm === '1'}
            onChange={(v) => setFullForm(v ? '1' : null)}
          />
        </Section>
      ) : null}

      <AccountPrivacy />
    </Screen>
  );
}

function NewAddress({ first, onSaved }: { first: boolean; onSaved: () => void }) {
  const { L, lang } = useL();
  const sellerApi = useSellerApi();
  const [label, setLabel] = useState('');
  const [details, setDetails] = useState('');
  const [isDefault, setIsDefault] = useState(false);
  const [point, setPoint] = useState<{ lat: number; lng: number } | null>(null);
  const [locating, setLocating] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function locate() {
    setLocating(true);
    setError(null);
    try {
      // Loaded here so the driver app, which never asks for this, does not need the module.
      const Location = await import('expo-location');
      const perm = await Location.requestForegroundPermissionsAsync();
      if (!perm.granted) {
        setError('location_denied');
        return;
      }
      const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
      setPoint({ lat: pos.coords.latitude, lng: pos.coords.longitude });
    } catch {
      setError('location_failed');
    } finally {
      setLocating(false);
    }
  }

  async function save() {
    if (!point) return;
    setBusy(true);
    setError(null);
    try {
      await sellerApi.addAddress({ ...point, label: label.trim() || L('المتجر', 'Shop'), details: details.trim() || undefined, isDefault: first || isDefault });
      setLabel('');
      setDetails('');
      setPoint(null);
      setIsDefault(false);
      onSaved();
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

  return (
    <Card>
      <Txt variant="bodyStrong">{first ? L('أضف مكان الاستلام', 'Add your pickup place') : L('مكان استلام آخر', 'Another pickup place')}</Txt>
      <Txt variant="small" tone="muted">
        {L('قف في متجرك أو مخزنك واضغط «استخدم موقعي الآن».', 'Stand in your shop or store room and tap “Use my location now”.')}
      </Txt>
      <Button variant={point ? 'secondary' : 'primary'} icon="navigate" title={point ? L('تم تحديد الموقع ✓', 'Location found ✓') : L('استخدم موقعي الآن', 'Use my location now')} onPress={locate} busy={locating} />
      {point && inAppMap ? (
        <>
          <Txt variant="small" tone="muted">
            {L('حرّك الخريطة حتى يقع الدبوس على باب متجرك بالضبط.', 'Move the map until the pin sits exactly on your shop’s door.')}
          </Txt>
          <PinPicker start={point} onChange={setPoint} label={L('اختر مكان متجرك على الخريطة', 'Choose your shop on the map')} />
        </>
      ) : point ? (
        <Txt variant="small" tone="muted" style={{ writingDirection: 'ltr' }}>
          {point.lat.toFixed(5)}, {point.lng.toFixed(5)}
        </Txt>
      ) : null}
      <Field label={L('الاسم', 'Name')} value={label} onChangeText={setLabel} placeholder={L('المتجر', 'Shop')} />
      <Field label={L('تفاصيل للسائق (اختياري)', 'Details for the driver (optional)')} value={details} onChangeText={setDetails} placeholder={L('الدور الثاني، الباب الأزرق', 'Second floor, blue door')} />
      {!first ? <Toggle label={L('اجعله الافتراضي', 'Make it the default')} value={isDefault} onChange={setIsDefault} /> : null}
      {localError ? <Txt tone="danger">{localError}</Txt> : null}
      <Button variant="accent" icon="check" title={L('احفظ المكان', 'Save this place')} onPress={save} busy={busy} disabled={!point} />
    </Card>
  );
}
