import { z } from 'zod';
import { phoneSchema } from './auth';
import type { VehicleType } from './pricing';

/**
 * What the public website at wasl.com.ly shows. The super admin edits it under Settings;
 * anything left empty is simply not shown, so the page never shows a placeholder.
 */
export const websiteSettingsSchema = z.object({
  /** Prices on the website: off until the price list is approved. */
  showPrices: z.boolean(),
  /** Support on WhatsApp, a Libyan number; empty hides it. */
  supportWhatsapp: z.string().trim().max(20),
  /** Store links; empty shows "coming soon". */
  sellerAndroidUrl: z.string().trim().url().max(500).or(z.literal('')),
  sellerIosUrl: z.string().trim().url().max(500).or(z.literal('')),
  driverAndroidUrl: z.string().trim().url().max(500).or(z.literal('')),
  driverIosUrl: z.string().trim().url().max(500).or(z.literal('')),
  /** The launch bonus for drivers, in plain words; empty hides the box. */
  driverBonusAr: z.string().trim().max(300),
  driverBonusEn: z.string().trim().max(300),
});
export type WebsiteSettings = z.infer<typeof websiteSettingsSchema>;
export const DEFAULT_WEBSITE_SETTINGS: WebsiteSettings = {
  showPrices: false,
  supportWhatsapp: '',
  sellerAndroidUrl: '',
  sellerIosUrl: '',
  driverAndroidUrl: '',
  driverIosUrl: '',
  driverBonusAr: '',
  driverBonusEn: '',
};

/** GET /public/site: everything the home page needs in one call. */
export interface SiteInfo {
  settings: Omit<WebsiteSettings, 'showPrices'>;
  showPrices: boolean;
  office: { address: string; hours: string; mapUrl: string | null };
  /** Only when prices are shown. */
  zones: { id: string; nameAr: string; nameEn: string }[];
}

/** GET /public/site/price: the fixed price from one zone to another for a vehicle, in dirhams. */
export interface SitePrice {
  vehicle: VehicleType;
  price: number | null;
}

export const LEAD_KINDS = ['seller', 'driver'] as const;
export type LeadKind = (typeof LEAD_KINDS)[number];
export const LEAD_STATUSES = ['new', 'called', 'joined', 'not_interested'] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];
export const LEAD_STATUS_LABEL: Record<LeadStatus, [string, string]> = {
  new: ['جديد', 'New'],
  called: ['اتصلنا به', 'Called'],
  joined: ['انضم', 'Joined'],
  not_interested: ['غير مهتم', 'Not interested'],
};

/** "Call me" from the website. `website` is a trap field people never see: bots fill it. */
export const leadSchema = z.object({
  kind: z.enum(LEAD_KINDS),
  name: z.string().trim().min(2).max(80),
  phone: phoneSchema,
  /** Shop or page name for a seller; vehicle for a driver. */
  extra: z.string().trim().max(120).optional().default(''),
  website: z.string().max(0).optional(),
  /** From an invite link; a wrong code is dropped, never an error. */
  inviteCode: z.string().trim().max(20).optional(),
});
export type LeadInput = z.input<typeof leadSchema>;

export const leadUpdateSchema = z.object({
  status: z.enum(LEAD_STATUSES),
  note: z.string().trim().max(500).optional(),
});

export interface LeadView {
  id: string;
  kind: LeadKind;
  name: string;
  phone: string;
  extra: string;
  status: LeadStatus;
  note: string | null;
  createdAt: string;
  handledAt: string | null;
  /** Who invited them, when they came through an invite link. */
  invitedBy?: { name: string | null; code: string } | null;
}

/** "Lost the link?": the order number and the recipient's phone open its page. */
export const trackLookupSchema = z.object({
  code: z
    .string()
    .trim()
    .transform((v) => Number(v.toUpperCase().replace(/^WS-?/, '')))
    .refine((n) => Number.isInteger(n) && n > 0 && n < 1e9, 'invalid_input'),
  phone: phoneSchema,
});
