import { z } from 'zod';
import type { LatLng } from './geo';
import type { PhotoView } from './orders';

/**
 * Each order has two conversations: the seller with the driver, and the
 * driver with the recipient. The seller and the recipient never see each
 * other's conversation with the driver; staff see both.
 */
export const CHAT_THREADS = ['seller_driver', 'driver_recipient'] as const;
export type ChatThread = (typeof CHAT_THREADS)[number];

export const CHAT_ROLES = ['seller', 'driver', 'recipient', 'staff'] as const;
export type ChatRole = (typeof CHAT_ROLES)[number];

export const CHAT_KINDS = ['text', 'photo', 'location', 'voice'] as const;
export type ChatKind = (typeof CHAT_KINDS)[number];

export const CHAT_TEXT_MAX = 1000;
/** Messages a recipient may send per order per hour, from a link without a login. */
export const RECIPIENT_MESSAGES_PER_HOUR = 40;
/** How often an open conversation checks for new messages. */
export const CHAT_POLL_MS = 3000;

/** A voice note is at most this long; recording stops by itself here. */
export const VOICE_MAX_SECONDS = 30;
/** A voice note on the order for the driver ("the shop is behind the mosque"). */
export const ORDER_VOICE_MAX_SECONDS = 20;
/** Shorter than this is almost always a slip of the finger. */
export const VOICE_MIN_SECONDS = 1;
/** The upload limit: 30 seconds from any phone or browser fits well under it. */
export const MAX_VOICE_BYTES = 3 * 1024 * 1024;

/** A voice note, re-encoded on the server so every phone and browser can play it. */
export interface VoiceView {
  url: string;
  seconds: number;
}

const point = { lat: z.number().min(-90).max(90), lng: z.number().min(-180).max(180) };

export const sendMessageSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), text: z.string().trim().min(1).max(CHAT_TEXT_MAX) }),
  z.object({ kind: z.literal('photo'), photoId: z.string().uuid(), text: z.string().trim().max(300).optional() }),
  z.object({ kind: z.literal('location'), ...point }),
]);
export type SendMessageInput = z.input<typeof sendMessageSchema>;

/** The recipient has no account, so no photo uploads: text and location. */
export const recipientMessageSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('text'), text: z.string().trim().min(1).max(CHAT_TEXT_MAX) }),
  z.object({ kind: z.literal('location'), ...point }),
]);

export const chatQuerySchema = z.object({
  /** Only messages after this one (its time), for polling. */
  after: z.string().datetime({ offset: true }).optional(),
});

export interface ChatMessage {
  id: string;
  from: ChatRole;
  /** The sender's first name, for staff and drivers; the recipient is shown by role. */
  fromName: string | null;
  mine: boolean;
  kind: ChatKind;
  text: string | null;
  photo: PhotoView | null;
  location: LatLng | null;
  voice: VoiceView | null;
  /** Support only: a note between staff, never shown to the customer. */
  internal?: boolean;
  at: string;
}

export interface ChatView {
  thread: ChatThread | 'support';
  orderCode: string;
  /** Shown under the header instead of the order code: a support request's code and topic. */
  title?: string;
  /** Messages can be sent while a driver has the order; afterwards the conversation is read-only. */
  open: boolean;
  /** Who is on the other side, for the header. */
  other: { role: ChatRole; name: string | null };
  messages: ChatMessage[];
}

/** Unread messages for a reader, per conversation. */
export type ChatUnread = Partial<Record<ChatThread, number>>;

/** One-tap replies, in Arabic and English, per sender and conversation. */
export const QUICK_REPLIES: Record<'seller' | 'driver' | 'recipient', Partial<Record<ChatThread, [string, string][]>>> = {
  seller: {
    seller_driver: [
      ['الطرد جاهز', 'The parcel is ready'],
      ['دقيقتين ويجهز', 'Ready in two minutes'],
      ['انتبه، الطرد قابل للكسر', 'Careful, it’s fragile'],
      ['اتصل بي عند الوصول', 'Call me when you arrive'],
    ],
  },
  driver: {
    seller_driver: [
      ['في الطريق إليك', 'On my way to you'],
      ['وصلت المتجر', 'I’m at the shop'],
      ['الزبون لا يرد', 'The customer isn’t answering'],
      ['العنوان غير واضح', 'The address isn’t clear'],
    ],
    driver_recipient: [
      ['استلمت طلبك وأنا في الطريق', 'I have your order and I’m on my way'],
      ['وصلت، أنا تحت', 'I’m here, downstairs'],
      ['لم أجد العنوان، أرسل موقعك', 'I can’t find the address, please send your location'],
      ['اتصلت بك ولم ترد', 'I called but you didn’t answer'],
    ],
  },
  recipient: {
    driver_recipient: [
      ['أنا نازل', 'Coming down'],
      ['انتظرني 5 دقائق من فضلك', 'Please wait 5 minutes'],
      ['اتصل بي عند الوصول', 'Call me when you arrive'],
      ['سلّمه لمن في البيت', 'Give it to whoever is home'],
    ],
  },
};
