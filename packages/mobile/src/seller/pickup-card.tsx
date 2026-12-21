import { useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import { errorMessage } from '@wasly/shared';
import { Button, Card, Icon, IconButton, Row, Txt, useTheme } from '../ds';
import { radii, space, touch } from '../ds/tokens';
import { useL } from '../i18n';
import { inAppMap, PinMap } from '../pin-map';
import { PickupAddress, useSellerApi } from './data';
import { zoneName } from './labels';

/**
 * "Delivering from": the chosen pickup place at the top of a new order, like Presto.
 * A tap opens "حدد عنوانك" to switch, edit, delete or add.
 */
export function PickupCard({ addresses, selectedId, onSelect, onChanged }: { addresses: PickupAddress[]; selectedId: string | null; onSelect: (id: string) => void; onChanged: () => void }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const a = addresses.find((x) => x.id === selectedId) ?? addresses[0];
  if (!a) return null;
  const line = [zoneName(a.zone, lang), a.building, a.details].filter(Boolean).join(' · ');

  return (
    <>
      <Card onPress={() => setOpen(true)} label={L(`الاستلام من ${a.label}. اضغط للتغيير`, `Pickup from ${a.label}. Tap to change`)}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Row style={{ flex: 1 }}>
            <Icon name="store" color={colors.brand} />
            <View style={{ flex: 1 }}>
              <Txt variant="label" tone="muted">{L('الاستلام من', 'Pickup from')}</Txt>
              <Txt variant="bodyStrong">{a.label}</Txt>
              {line ? <Txt variant="small" tone="muted" numberOfLines={1}>{line}</Txt> : null}
            </View>
          </Row>
          <Txt variant="label" style={{ color: colors.brand }}>{addresses.length > 1 ? L('تغيير', 'Change') : L('تعديل', 'Edit')}</Txt>
        </Row>
        {inAppMap ? <PinMap pins={[{ lat: a.lat, lng: a.lng, kind: 'pickup', label: a.label }]} height={90} /> : null}
      </Card>
      <AddressSheet
        visible={open}
        addresses={addresses}
        selectedId={a.id}
        onClose={() => setOpen(false)}
        onSelect={(id) => {
          onSelect(id);
          setOpen(false);
        }}
        onChanged={onChanged}
      />
    </>
  );
}

function AddressSheet({
  visible,
  addresses,
  selectedId,
  onClose,
  onSelect,
  onChanged,
}: {
  visible: boolean;
  addresses: PickupAddress[];
  selectedId: string;
  onClose: () => void;
  onSelect: (id: string) => void;
  onChanged: () => void;
}) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const sellerApi = useSellerApi();
  const [error, setError] = useState<string | null>(null);
  const limit = addresses[0]?.limit ?? 3;
  const full = addresses.length >= limit;

  const go = (edit: string) => {
    onClose();
    router.push({ pathname: '/addresses', params: { edit } } as never);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.35)' }} onPress={onClose} accessibilityLabel={L('إغلاق', 'Close')} />
      <View style={{ backgroundColor: colors.surface, borderTopLeftRadius: radii.lg, borderTopRightRadius: radii.lg, padding: space.lg, gap: space.md, maxHeight: '75%' }}>
        <Row style={{ justifyContent: 'space-between' }}>
          <Txt variant="title">{L('حدد عنوانك', 'Choose your address')}</Txt>
          <IconButton icon="close" tone="muted" label={L('إغلاق', 'Close')} onPress={onClose} />
        </Row>
        <ScrollView contentContainerStyle={{ gap: space.sm }} accessibilityRole="radiogroup">
          {addresses.map((a) => {
            const on = a.id === selectedId;
            return (
              <Pressable
                key={a.id}
                onPress={() => onSelect(a.id)}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
                accessibilityLabel={a.label}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  gap: space.md,
                  minHeight: touch.min,
                  padding: space.md,
                  borderRadius: radii.md,
                  borderWidth: on ? 2 : 1,
                  borderColor: on ? colors.brand : colors.border,
                }}
              >
                <View style={{ width: 22, height: 22, borderRadius: 11, borderWidth: 2, borderColor: on ? colors.brand : colors.border, alignItems: 'center', justifyContent: 'center' }}>
                  {on ? <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: colors.brand }} /> : null}
                </View>
                <View style={{ flex: 1 }}>
                  <Txt variant="bodyStrong">
                    {a.label}
                    {a.isDefault ? ` · ${L('الافتراضي', 'default')}` : ''}
                  </Txt>
                  <Txt variant="small" tone="muted" numberOfLines={1}>
                    {[zoneName(a.zone, lang), a.building, a.details].filter(Boolean).join(' · ')}
                  </Txt>
                </View>
                <IconButton icon="pin" tone="muted" label={L(`عدّل ${a.label}`, `Edit ${a.label}`)} onPress={() => go(a.id)} />
                {addresses.length > 1 ? (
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
                            onChanged();
                          },
                        },
                      ])
                    }
                  />
                ) : null}
              </Pressable>
            );
          })}
        </ScrollView>
        {error ? <Txt tone="danger">{errorMessage(lang, error)}</Txt> : null}
        <Button variant="secondary" icon="plus" title={full ? L(`وصلت للحد (${limit})`, `At the limit (${limit})`) : L('أضف عنوانًا', 'Add an address')} onPress={() => go('new')} disabled={full} />
      </View>
    </Modal>
  );
}
