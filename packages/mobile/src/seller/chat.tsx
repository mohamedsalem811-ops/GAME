import { ChatScreen } from '../chat';
import { useSellerApi } from './data';

/** The seller's conversation with the order's driver. */
export function SellerChatScreen({ id }: { id: string }) {
  const sellerApi = useSellerApi();
  return (
    <ChatScreen
      me="seller"
      thread="seller_driver"
      home={`/orders/${id}`}
      api={{ load: (after) => sellerApi.chat(id, after), send: (body) => sellerApi.sendChat(id, body), sendVoice: (uri) => sellerApi.sendVoice(id, uri) }}
    />
  );
}
