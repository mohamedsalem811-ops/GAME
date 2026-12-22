import { requireOptionalNativeModule } from 'expo';
import { File, Paths } from 'expo-file-system';

/** In builds that include the sharing module (seller and driver 1.4.0 on); older builds updated over the air hide these. */
export const canShareFiles = requireOptionalNativeModule('ExpoSharing') !== null;

/**
 * A card as a picture, through the phone's share sheet: for WhatsApp Status or Instagram,
 * where a link is not enough. Downloads it first, then shares the file.
 */
export async function sharePicture(url: string, title: string): Promise<void> {
  if (!canShareFiles) return;
  const Sharing = require('expo-sharing') as typeof import('expo-sharing');
  const target = new File(Paths.cache, `wasly-card-${Date.now()}.png`);
  const file = await File.downloadFileAsync(url, target, { idempotent: true });
  await Sharing.shareAsync(file.uri, { mimeType: 'image/png', UTI: 'public.png', dialogTitle: title });
}
