import { z } from 'zod';
import { lyd, type Dirhams } from './money';

/**
 * Money rules the super admin sets in the dashboard. Fees and the driver's share
 * live with the prices (PricingSettings); these are about cash, transfers and payouts.
 */
export const financeSettingsSchema = z.object({
  /** Most cash a driver may hold for Wasly before offers stop (dirhams). */
  driverCashLimit: z.number().int().min(0),
  /** Hours a driver has to hand cash in at the cash point office before offers stop. */
  settlementHours: z.number().int().min(1).max(24 * 14),
  /** Days sellers are paid, 0 = Sunday … 6 = Saturday. */
  payoutDays: z.array(z.number().int().min(0).max(6)).min(1).max(7),
  /** Smaller balances wait for the next payout day (dirhams). */
  payoutMinimum: z.number().int().min(0),
  /** For bank-transfer orders, the driver hands over the parcel only once finance has confirmed the money arrived. */
  transferBeforeDelivery: z.boolean(),
  /** Charge sellers the waiting fee when a driver waits past the free minutes. */
  chargeWaiting: z.boolean(),
  /** Where recipients send bank transfers; shown on the pin and tracking pages. */
  bank: z.object({
    bankName: z.string().trim().max(80),
    accountName: z.string().trim().max(120),
    accountNumber: z.string().trim().max(60),
    iban: z.string().trim().max(60),
  }),
  /** The cash point office, shown to drivers with the amount to hand in. */
  cashPoint: z.object({
    address: z.string().trim().max(300),
    hours: z.string().trim().max(200),
  }),
});
export type FinanceSettings = z.infer<typeof financeSettingsSchema>;

/** Starting values; the super admin changes every one of them. */
export const DEFAULT_FINANCE_SETTINGS: FinanceSettings = {
  driverCashLimit: lyd(1500),
  settlementHours: 48,
  payoutDays: [0, 3],
  payoutMinimum: lyd(20),
  transferBeforeDelivery: true,
  chargeWaiting: true,
  bank: { bankName: '', accountName: '', accountNumber: '', iban: '' },
  cashPoint: { address: '', hours: '' },
};

export const WEEKDAYS: [string, string][] = [
  ['الأحد', 'Sunday'],
  ['الاثنين', 'Monday'],
  ['الثلاثاء', 'Tuesday'],
  ['الأربعاء', 'Wednesday'],
  ['الخميس', 'Thursday'],
  ['الجمعة', 'Friday'],
  ['السبت', 'Saturday'],
];

/**
 * The ledger's accounts, as Wasly's books see them: money held (cash desk,
 * bank, cash in drivers' hands) counts up; money owed to others (sellers,
 * transfers waiting for delivery, earnings) and Wasly's own revenue count down.
 * Every movement is a set of entries that adds up to zero.
 */
export const LEDGER_ACCOUNTS = ['driver', 'seller_cash', 'seller_bank', 'revenue', 'cash_desk', 'bank', 'transfers'] as const;
export type LedgerAccount = (typeof LEDGER_ACCOUNTS)[number];

export const LEDGER_KINDS = [
  'delivery',
  'transfer_received',
  'transfer_refund',
  'cancellation_fee',
  'return_fee',
  'waiting_fee',
  'settlement',
  'payout',
  'deposit',
  'adjustment',
  'claim',
] as const;
export type LedgerKind = (typeof LEDGER_KINDS)[number];

export const PAYOUT_CHANNELS = ['cash', 'bank'] as const;
export type PayoutChannel = (typeof PAYOUT_CHANNELS)[number];

export const KIND_LABEL: Record<LedgerKind, [string, string]> = {
  delivery: ['توصيل', 'Delivery'],
  transfer_received: ['تحويل وصل', 'Transfer received'],
  transfer_refund: ['إرجاع تحويل', 'Transfer refunded'],
  cancellation_fee: ['رسوم إلغاء', 'Cancellation fee'],
  return_fee: ['رسوم إرجاع', 'Return fee'],
  waiting_fee: ['رسوم انتظار', 'Waiting fee'],
  settlement: ['تسوية في المكتب', 'Settled at the office'],
  payout: ['دفعة للتاجر', 'Payout'],
  deposit: ['إيداع في البنك', 'Bank deposit'],
  adjustment: ['تصحيح', 'Adjustment'],
  claim: ['تعويض', 'Compensation'],
};

/* ---- Requests ---- */

const amount = z.number().int().refine((n) => n !== 0, 'zero');

/** The cash desk: a positive amount is cash the driver hands in; negative, cash the office pays the driver. */
/** A fresh id per form: the same request sent twice (a double click, a retry) is made only once. */
export const requestIdSchema = z.string().uuid().optional();
export const settleSchema = z.object({ amount, note: z.string().trim().max(200).optional(), requestId: requestIdSchema });
export const transferConfirmSchema = z.object({ ref: z.string().trim().min(1).max(80) });
export const payoutSchema = z.object({
  sellerId: z.string().uuid(),
  channel: z.enum(PAYOUT_CHANNELS),
  amount: z.number().int().positive(),
  ref: z.string().trim().max(80).optional(),
  requestId: requestIdSchema,
  /** Super admin only: pay a balance below the smallest payout. */
  belowMinimum: z.boolean().optional(),
});
export const depositSchema = z.object({ amount: z.number().int().positive(), ref: z.string().trim().max(80).optional() });
/** A correction by the super admin, always with a reason; the other side is Wasly's revenue. */
export const adjustSchema = z.object({
  account: z.enum(['driver', 'seller_cash', 'seller_bank']),
  partyId: z.string().uuid(),
  /** Positive: Wasly owes them more (seller) / they owe Wasly less (driver). */
  amount,
  note: z.string().trim().min(3).max(200),
});
export const payoutAccountSchema = z.object({
  bankName: z.string().trim().max(80),
  accountName: z.string().trim().max(120),
  accountNumber: z.string().trim().max(60),
});
export type PayoutAccount = z.infer<typeof payoutAccountSchema>;

/* ---- Views ---- */

/** One line of a statement, from the reader's side: positive is in their favour. */
export interface StatementLine {
  id: string;
  kind: LedgerKind;
  orderCode: string | null;
  orderId: string | null;
  amount: Dirhams;
  /** Cash or bank, for sellers. */
  channel?: PayoutChannel;
  ref: string | null;
  note: string | null;
  at: string;
}

export interface DriverMoney {
  /** Cash the driver holds for Wasly; negative when Wasly owes the driver. */
  owed: Dirhams;
  limit: Dirhams;
  /** Hand it in by then, or offers stop. */
  dueBy: string | null;
  /** Offers are stopped until the driver settles. */
  blocked: 'limit' | 'late' | null;
  earnings: { today: Dirhams; week: Dirhams; month: Dirhams };
  cashPoint: FinanceSettings['cashPoint'];
  /** What the QR code at the cash desk holds. */
  qr: string;
  lines: StatementLine[];
}

export interface SellerMoney {
  /** What Wasly owes the seller, by how it will be paid; negative when the seller owes fees. */
  cash: Dirhams;
  bank: Dirhams;
  nextPayout: string;
  payoutDays: number[];
  payoutMinimum: Dirhams;
  account: PayoutAccount | null;
  lines: StatementLine[];
}

/** Payment by transfer, for the pin and tracking pages. */
export interface TransferInfo {
  amount: Dirhams;
  confirmed: boolean;
  bank: FinanceSettings['bank'];
  /** Write this as the transfer's reference. */
  reference: string;
}

export const DRIVER_QR_PREFIX = 'WASLY-D:';

/** The next payout date (Tripoli time) on or after `from`. */
export function nextPayoutDate(days: number[], from = new Date()): Date {
  const tripoli = new Date(from.getTime() + 2 * 3600_000);
  for (let i = 0; i < 9; i++) {
    const d = new Date(Date.UTC(tripoli.getUTCFullYear(), tripoli.getUTCMonth(), tripoli.getUTCDate() + i));
    const at = new Date(d.getTime() - 2 * 3600_000 + 9 * 3600_000);
    if (days.includes(d.getUTCDay()) && at >= from) return at;
  }
  return from;
}
