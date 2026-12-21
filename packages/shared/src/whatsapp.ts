import { z } from 'zod';

/** Wasly's WhatsApp messages. Each has its own switch in Settings, under the one for the whole feature. */
export const WHATSAPP_TYPES = ['location', 'ready', 'saved_place', 'on_the_way', 'try_at_door', 'delivered', 'payout_sent'] as const;
export type WhatsappType = (typeof WHATSAPP_TYPES)[number];

export const WHATSAPP_TYPE_LABEL: Record<WhatsappType, [string, string]> = {
  location: ['طلب الموقع', 'Location needed'],
  ready: ['جاهز تستلم؟ (المنطقة معروفة)', 'Ready? (area known)'],
  saved_place: ['أُرسل إلى مكان محفوظ', 'Sent to a saved place'],
  on_the_way: ['الطلب في الطريق', 'On the way'],
  try_at_door: ['القياس عند الباب', 'Try at the door'],
  delivered: ['وصل الطلب، مع البطاقة', 'Delivered, with the card'],
  payout_sent: ['أُرسل التحويل (للمتاجر)', 'Payout sent (to shops)'],
};

export const whatsappSettingsSchema = z.object({
  types: z.object(Object.fromEntries(WHATSAPP_TYPES.map((t) => [t, z.boolean()])) as Record<WhatsappType, z.ZodBoolean>),
});
export type WhatsappSettings = z.infer<typeof whatsappSettingsSchema>;
export const DEFAULT_WHATSAPP_SETTINGS: WhatsappSettings = {
  types: Object.fromEntries(WHATSAPP_TYPES.map((t) => [t, true])) as Record<WhatsappType, boolean>,
};

export interface WhatsappTemplateView {
  name: string;
  type: WhatsappType;
  text: string;
  buttons: string[];
  /** Meta's word: APPROVED, PENDING, REJECTED… Null: not submitted yet. */
  status: string | null;
  reason: string | null;
}

export interface WhatsappAdminView {
  /** Every key is on the server. */
  configured: boolean;
  /** Names of the keys still missing (never their values). */
  missing: string[];
  webhookUrl: string;
  settings: WhatsappSettings;
  templates: WhatsappTemplateView[];
}

export interface WhatsappReport {
  month: string;
  types: { type: string; sent: number; delivered: number; read: number; failed: number; texts: number }[];
  /** Meta's own total for the month, in the account's currency. Null: not available. */
  cost: { amount: number; currency: string | null; messages: number } | null;
}
