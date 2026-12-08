import type { ChatThread, ChatView } from "@wasly/shared";
import { useAuth } from "../auth";
import { ChatScreen } from "../chat";
import { voiceForm } from "../voice";

/** The driver's conversation with the seller or the recipient of an order. */
export function DriverChatScreen({
  orderId,
  thread,
}: {
  orderId: string;
  thread: ChatThread;
}) {
  const { request } = useAuth();
  const base = `/driver/orders/${orderId}/chat/${thread}`;
  return (
    <ChatScreen
      me="driver"
      thread={thread}
      home="/home"
      api={{
        load: (after) =>
          request<ChatView>(
            after ? `${base}?after=${encodeURIComponent(after)}` : base,
          ),
        send: (body) =>
          request<ChatView>(base, {
            method: "POST",
            body: JSON.stringify(body),
          }),
        sendVoice: async (uri) =>
          request<ChatView>(`${base}/voice`, {
            method: "POST",
            body: await voiceForm(uri),
          }),
      }}
    />
  );
}
