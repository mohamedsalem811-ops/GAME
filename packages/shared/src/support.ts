import { z } from 'zod';
import { CHAT_TEXT_MAX, ChatRole, sendMessageSchema } from './chat';
import type { Dirhams } from './money';
import type { OrderStatus } from './orders';

/**
 * Support: a seller, driver or recipient asks Wasly for help, in a conversation
 * the support team answers from the dashboard. A seller can claim compensation
 * for an order (a damaged or lost parcel, missing cash); finance or an admin decides.
 */

export const SUPPORT_CATEGORIES = ['order', 'money', 'app', 'account', 'other'] as const;
export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

export const TICKET_STATUSES = ['open', 'waiting', 'resolved'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const CLAIM_REASONS = ['damaged', 'lost', 'missing_cash', 'other'] as const;
export type ClaimReason = (typeof CLAIM_REASONS)[number];

export const CLAIM_STATUSES = ['pending', 'approved', 'rejected'] as const;
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];

/** Who pays an approved claim: Wasly, or the driver who had the parcel. */
export const CLAIM_PAYERS = ['wasly', 'driver'] as const;
export type ClaimPayer = (typeof CLAIM_PAYERS)[number];

export const ticketCode = (number: number) => `S-${number}`;

export const openTicketSchema = z
  .object({
    orderId: z.string().uuid().optional(),
    category: z.enum(SUPPORT_CATEGORIES),
    text: z.string().trim().min(3).max(CHAT_TEXT_MAX),
    photoId: z.string().uuid().optional(),
    /** Sellers only, about one of their orders. */
    claim: z.object({ reason: z.enum(CLAIM_REASONS), amount: z.number().int().positive().max(100_000_000) }).optional(),
  })
  .refine((t) => !t.claim || t.orderId, { message: 'claim_needs_order', path: ['orderId'] });
export type OpenTicketInput = z.input<typeof openTicketSchema>;

/** The seller says whether a returned parcel reached them as it left; a problem opens a support ticket. */
export const returnCheckSchema = z
  .object({ ok: z.boolean(), text: z.string().trim().min(3).max(CHAT_TEXT_MAX).optional(), photoId: z.string().uuid().optional() })
  .refine((r) => r.ok || r.text, { message: 'text_needed', path: ['text'] });
export type ReturnCheckInput = z.input<typeof returnCheckSchema>;

/** The recipient, from the tracking page: text only. */
export const recipientTicketSchema = z.object({ text: z.string().trim().min(3).max(CHAT_TEXT_MAX) });

/** Staff open a ticket for a phone call: about a person (by phone) and/or an order. */
export const staffTicketSchema = z
  .object({
    phone: z.string().trim().optional(),
    orderId: z.string().uuid().optional(),
    category: z.enum(SUPPORT_CATEGORIES),
    text: z.string().trim().min(3).max(CHAT_TEXT_MAX),
  })
  .refine((t) => t.phone || t.orderId, { message: 'who_or_order', path: ['phone'] });

export const staffMessageSchema = z.intersection(sendMessageSchema, z.object({ internal: z.boolean().default(false) }));

export const updateTicketSchema = z.object({
  status: z.enum(TICKET_STATUSES).optional(),
  assignedTo: z.string().uuid().nullable().optional(),
  category: z.enum(SUPPORT_CATEGORIES).optional(),
});

export const claimDecisionSchema = z.discriminatedUnion('decision', [
  z.object({
    decision: z.literal('approve'),
    amount: z.number().int().positive().max(100_000_000),
    payer: z.enum(CLAIM_PAYERS),
    note: z.string().trim().min(3).max(300),
  }),
  z.object({ decision: z.literal('reject'), note: z.string().trim().min(3).max(300) }),
]);

export const supportListSchema = z.object({
  status: z.enum(TICKET_STATUSES).optional(),
  claims: z.coerce.boolean().optional(),
  mine: z.coerce.boolean().optional(),
});

export interface ClaimView {
  reason: ClaimReason;
  amount: Dirhams;
  status: ClaimStatus;
  approvedAmount: Dirhams | null;
  payer: ClaimPayer | null;
  note: string | null;
  decidedAt: string | null;
}

/** One request as its opener sees it in the app. */
export interface TicketSummary {
  id: string;
  code: string;
  category: SupportCategory;
  status: TicketStatus;
  order: { id: string; code: string } | null;
  /** The start of the first message. */
  subject: string;
  createdAt: string;
  lastMessageAt: string;
  unread: number;
  claim: ClaimView | null;
}

/** The same, for staff, with who opened it and who handles it. */
export interface StaffTicketSummary extends TicketSummary {
  opener: { role: ChatRole; id: string | null; name: string | null; phone: string | null };
  assignee: { id: string; name: string | null } | null;
  /** The last message came from the customer: it is the team's turn. */
  awaitingStaff: boolean;
}

export interface StaffTicketDetail extends StaffTicketSummary {
  orderInfo: {
    id: string;
    code: string;
    status: OrderStatus;
    driver: { id: string; name: string | null; phone: string } | null;
    seller: { id: string; name: string | null; phone: string };
    recipient: { name: string; phone: string };
  } | null;
  /** Until when an answer reaches this customer on WhatsApp; null when it doesn't. */
  whatsappUntil: string | null;
}

export interface SupportCounts {
  open: number;
  waiting: number;
  /** Open tickets whose last message is from the customer. */
  needsReply: number;
  claimsPending: number;
}

export const SUPPORT_CATEGORY_LABEL: Record<SupportCategory, [string, string]> = {
  order: ['مشكلة في طلب', 'A problem with an order'],
  money: ['المال والدفعات', 'Money and payouts'],
  app: ['التطبيق لا يعمل', 'The app isn’t working'],
  account: ['حسابي', 'My account'],
  other: ['شيء آخر', 'Something else'],
};

export const TICKET_STATUS_LABEL: Record<TicketStatus, [string, string]> = {
  open: ['مفتوح', 'Open'],
  waiting: ['ردّ فريق وصّلي', 'Wasly replied'],
  resolved: ['مغلق', 'Closed'],
};

/** The same statuses, as the support team reads them. */
export const TICKET_STATUS_STAFF_LABEL: Record<TicketStatus, [string, string]> = {
  open: ['مفتوح', 'Open'],
  waiting: ['بانتظار العميل', 'Waiting on customer'],
  resolved: ['مغلق', 'Resolved'],
};

export const CLAIM_REASON_LABEL: Record<ClaimReason, [string, string]> = {
  damaged: ['الطرد تضرّر', 'Parcel damaged'],
  lost: ['الطرد ضاع', 'Parcel lost'],
  missing_cash: ['مبلغ التحصيل ناقص', 'Collected cash is short'],
  other: ['سبب آخر', 'Another reason'],
};

export const CLAIM_STATUS_LABEL: Record<ClaimStatus, [string, string]> = {
  pending: ['قيد المراجعة', 'Being reviewed'],
  approved: ['مقبول', 'Approved'],
  rejected: ['مرفوض', 'Not approved'],
};
