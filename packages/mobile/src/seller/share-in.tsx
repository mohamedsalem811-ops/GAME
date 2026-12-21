import { useEffect } from 'react';
import { requireOptionalNativeModule } from 'expo';
import { router } from 'expo-router';
import { File, Paths } from 'expo-file-system';

/** In builds that include the sharing module (1.4.0 on); older builds updated over the air hide these. */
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

/**
 * Text shared into Wasly from another app (a customer's WhatsApp message, a location link):
 * opens a new order with it filled in, as "Paste from chat" does.
 */
function Listener() {
  const { useIncomingShare } = require('expo-sharing') as typeof import('expo-sharing');
  const { sharedPayloads, clearSharedPayloads } = useIncomingShare();
  useEffect(() => {
    const text = sharedPayloads
      .filter((p) => p.shareType === 'text' || p.shareType === 'url')
      .map((p) => p.value)
      .filter(Boolean)
      .join('\n')
      .slice(0, 4000);
    if (!text) return;
    clearSharedPayloads();
    router.push(`/orders/new?shared=${encodeURIComponent(text)}` as never);
  }, [sharedPayloads, clearSharedPayloads]);
  return null;
}

export function IncomingShare() {
  return canShareFiles ? <Listener /> : null;
}
