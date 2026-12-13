import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Linking, Modal, Platform, Pressable, View } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { errorMessage, MAX_PARCEL_PHOTOS, PhotoKind, PhotoView } from '@wasly/shared';
import { Button, Icon, Row, Txt, useTheme } from './ds';
import { radii, space } from './ds/tokens';
import { useL } from './i18n';
import { useAuth } from './auth';

/** Longest side sent from the phone: about 300 KB, quick on a weak network. */
/** Sharp enough to read a label or a house number, small enough for a weak network (about 200 KB). */
const UPLOAD_MAX_SIDE = 1280;

interface Item {
  key: string;
  uri: string;
  state: 'uploading' | 'done' | 'failed';
  photo?: PhotoView;
  error?: string;
}

/** Shrinks a photo on the phone, then uploads it. The server re-encodes it and drops its location data. */
export function usePhotoUploads(kind: PhotoKind, max = MAX_PARCEL_PHOTOS) {
  const { request } = useAuth();
  const [items, setItems] = useState<Item[]>([]);
  const counter = useRef(0);

  const update = (key: string, patch: Partial<Item>) => setItems((list) => list.map((i) => (i.key === key ? { ...i, ...patch } : i)));

  const upload = useCallback(
    async (key: string, uri: string) => {
      update(key, { state: 'uploading', error: undefined });
      try {
        const form = new FormData();
        form.append('kind', kind);
        if (Platform.OS === 'web') {
          form.append('photo', await (await fetch(uri)).blob(), 'photo.jpg');
        } else {
          form.append('photo', { uri, name: 'photo.jpg', type: 'image/jpeg' } as unknown as Blob);
        }
        // A dropped connection gets one quiet retry; a spare upload that never gets used is cleared later.
        const photo = await request<PhotoView>('/photos', { method: 'POST', body: form }).catch(async (e) => {
          if ((e as { code?: string }).code !== 'network') throw e;
          await new Promise((r) => setTimeout(r, 2000));
          return request<PhotoView>('/photos', { method: 'POST', body: form });
        });
        update(key, { state: 'done', photo });
      } catch (e) {
        update(key, { state: 'failed', error: (e as { code?: string }).code ?? 'network' });
      }
    },
    [kind, request],
  );

  async function add(asset: ImagePicker.ImagePickerAsset) {
    const key = `p${++counter.current}`;
    let uri = asset.uri;
    try {
      const ctx = ImageManipulator.manipulate(asset.uri);
      if (Math.max(asset.width, asset.height) > UPLOAD_MAX_SIDE) {
        ctx.resize(asset.width >= asset.height ? { width: UPLOAD_MAX_SIDE } : { height: UPLOAD_MAX_SIDE });
      }
      const saved = await (await ctx.renderAsync()).saveAsync({ compress: 0.65, format: SaveFormat.JPEG });
      uri = saved.uri;
    } catch {
      // Send the original; the server shrinks it anyway.
    }
    setItems((list) => [...list, { key, uri, state: 'uploading' }]);
    await upload(key, uri);
  }

  return {
    items,
    room: max - items.length,
    add,
    retry: (key: string) => {
      const item = items.find((i) => i.key === key);
      if (item) upload(key, item.uri);
    },
    remove: (key: string) => setItems((list) => list.filter((i) => i.key !== key)),
    clear: () => setItems([]),
    ids: items.flatMap((i) => (i.photo ? [i.photo.id] : [])),
    uploading: items.some((i) => i.state === 'uploading'),
    failed: items.some((i) => i.state === 'failed'),
    /** Photos that could not go up for lack of signal: a driver's step keeps them to send later. */
    waiting: items.flatMap((i) => (i.state === 'failed' && i.error === 'network' ? [i.uri] : [])),
    /** A photo the server refused (not just no signal). */
    refused: items.some((i) => i.state === 'failed' && i.error !== 'network'),
  };
}

export type PhotoUploads = ReturnType<typeof usePhotoUploads>;

const THUMB = 88;

/**
 * Up to three photos: from the camera, or also from the gallery.
 * cameraOnly is for drivers' proof photos (pickup, delivery, failed attempt):
 * they must be taken there and then, never picked from the gallery.
 */
export function PhotoPicker({ uploads, hint, cameraOnly }: { uploads: PhotoUploads; hint?: string; cameraOnly?: boolean }) {
  const { L, lang } = useL();
  const { colors } = useTheme();
  const [denied, setDenied] = useState(false);

  async function pick(source: 'camera' | 'library') {
    setDenied(false);
    const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], quality: 0.8, exif: false };
    let result: ImagePicker.ImagePickerResult;
    if (source === 'camera' && (Platform.OS !== 'web' || cameraOnly)) {
      const permission = await ImagePicker.requestCameraPermissionsAsync();
      if (!permission.granted) {
        setDenied(true);
        return;
      }
      result = await ImagePicker.launchCameraAsync(options);
    } else {
      result = await ImagePicker.launchImageLibraryAsync({ ...options, allowsMultipleSelection: true, selectionLimit: uploads.room });
    }
    if (result.canceled) return;
    for (const asset of result.assets.slice(0, uploads.room)) await uploads.add(asset);
  }

  return (
    <View style={{ gap: space.sm }}>
      {uploads.items.length ? (
        <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
          {uploads.items.map((item, n) => (
            <View key={item.key} style={{ width: THUMB, height: THUMB }}>
              <Image
                source={{ uri: item.uri }}
                style={{ width: THUMB, height: THUMB, borderRadius: radii.md, backgroundColor: colors.surfaceMuted, opacity: item.state === 'done' ? 1 : 0.6 }}
                contentFit="cover"
                accessibilityLabel={L(`صورة الطرد ${n + 1}`, `Parcel photo ${n + 1}`)}
              />
              {item.state === 'uploading' ? (
                <View style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center' }}>
                  <ActivityIndicator color={colors.text} accessibilityLabel={L('يرفع الصورة', 'Uploading the photo')} />
                </View>
              ) : null}
              {item.state === 'failed' ? (
                <Pressable
                  onPress={() => uploads.retry(item.key)}
                  accessibilityRole="button"
                  accessibilityLabel={L('لم تُرفع الصورة. أعد المحاولة', 'The photo did not upload. Try again')}
                  style={{ position: 'absolute', inset: 0, alignItems: 'center', justifyContent: 'center', borderRadius: radii.md, backgroundColor: colors.dangerSoft }}
                >
                  <Icon name="undo" color={colors.danger} />
                  <Txt variant="label" tone="danger">{L('أعد', 'Retry')}</Txt>
                </Pressable>
              ) : null}
              <Pressable
                onPress={() => uploads.remove(item.key)}
                accessibilityRole="button"
                accessibilityLabel={L(`احذف صورة الطرد ${n + 1}`, `Remove parcel photo ${n + 1}`)}
                hitSlop={10}
                style={{ position: 'absolute', top: -8, end: -8, width: 28, height: 28, borderRadius: 14, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' }}
              >
                <Icon name="close" size={16} color={colors.background} strokeWidth={2.5} />
              </Pressable>
            </View>
          ))}
        </Row>
      ) : null}
      {uploads.room > 0 ? (
        <Row gap={space.sm}>
          <View style={{ flex: 1 }}>
            <Button variant={cameraOnly ? 'accent' : 'secondary'} icon="camera" title={L('صوّر الطرد', 'Take a photo')} onPress={() => pick('camera')} />
          </View>
          {cameraOnly ? null : (
            <View style={{ flex: 1 }}>
              <Button variant="secondary" icon="image" title={L('من المعرض', 'From gallery')} onPress={() => pick('library')} />
            </View>
          )}
        </Row>
      ) : null}
      {hint ? <Txt variant="small" tone="muted">{hint}</Txt> : null}
      {uploads.items.find((i) => i.state === 'failed') ? (
        <Txt variant="small" tone="danger" accessibilityLiveRegion="polite">
          {errorMessage(lang, uploads.items.find((i) => i.state === 'failed')!.error ?? 'network')}
        </Txt>
      ) : null}
      {denied ? (
        <Txt variant="small" tone="danger" accessibilityLiveRegion="polite" onPress={() => Linking.openSettings()}>
          {cameraOnly
            ? L('وصّلي يحتاج الكاميرا لتصوير الطرد. اسمح بها من الإعدادات (اضغط هنا).', 'Wasly needs the camera to photograph the parcel. Allow it in Settings (tap here).')
            : L('وصّلي لا يستطيع فتح الكاميرا. اسمح بها من الإعدادات (اضغط هنا)، أو اختر من المعرض.', 'Wasly cannot open the camera. Allow it in Settings (tap here), or pick from the gallery.')}
        </Txt>
      ) : null}
    </View>
  );
}

/** Photos on an order, in a row; tap one to see it full size. */
export function PhotoStrip({ photos, onOpen }: { photos: PhotoView[]; onOpen?: (photo: PhotoView) => void }) {
  const { L } = useL();
  const { colors } = useTheme();
  if (!photos.length) return null;
  return (
    <Row gap={space.sm} style={{ flexWrap: 'wrap' }}>
      {photos.map((p, n) => (
        <Pressable key={p.id} onPress={() => onOpen?.(p)} accessibilityRole="imagebutton" accessibilityLabel={L(`صورة الطرد ${n + 1}، اضغط للتكبير`, `Parcel photo ${n + 1}, tap to enlarge`)}>
          <Image source={{ uri: p.url, cacheKey: p.id }} style={{ width: THUMB, height: THUMB, borderRadius: radii.md, backgroundColor: colors.surfaceMuted }} contentFit="cover" cachePolicy="memory-disk" />
        </Pressable>
      ))}
    </Row>
  );
}

/** One photo, full screen; tap anywhere or the close button to go back. */
export function PhotoViewer({ photo, onClose }: { photo: PhotoView | null; onClose: () => void }) {
  const { L } = useL();
  return (
    <Modal visible={!!photo} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel={L('أغلق الصورة', 'Close the photo')} style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center' }}>
        {photo ? <Image source={{ uri: photo.url, cacheKey: photo.id }} style={{ width: '100%', height: '80%' }} contentFit="contain" /> : null}
        <View style={{ position: 'absolute', top: 48, end: 20, width: 44, height: 44, borderRadius: 22, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="close" color="#FFFFFF" />
        </View>
      </Pressable>
    </Modal>
  );
}
