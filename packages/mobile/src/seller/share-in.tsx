import { useEffect } from 'react';
import { router } from 'expo-router';
import { canShareFiles } from '../share-picture';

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
