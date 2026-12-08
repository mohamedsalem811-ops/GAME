import { z } from 'zod';

/** How long chats, voice notes and photos are kept after an order ends. The super admin sets these. */
export const privacySettingsSchema = z.object({
  /** Parcel, pickup, delivery, attempt and return photos. */
  mediaDays: z.number().int().min(30).max(3650),
  /** Chat messages and voice notes between seller, driver and recipient. */
  chatDays: z.number().int().min(30).max(3650),
  /** The recipient's name, phone and address on the order. The order and its money stay. */
  recipientDays: z.number().int().min(90).max(3650),
});
export type PrivacySettings = z.infer<typeof privacySettingsSchema>;

export const DEFAULT_PRIVACY_SETTINGS: PrivacySettings = { mediaDays: 180, chatDays: 180, recipientDays: 365 };

/** Asking to delete one's own account, from the app. */
export const deletionRequestSchema = z.object({ reason: z.string().trim().max(500).optional() });
