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
  /** The smallest withdrawal a seller can ask for (dirhams). */
  payoutMinimum: z.number().int().min(0),
  /** Most a seller can withdraw in one day, Tripoli time (dirhams); 0 = no limit. */
  withdrawDailyLimit: z.number().int().min(0),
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
  payoutMinimum: lyd(20),
  withdrawDailyLimit: lyd(5000),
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
  'launch_bonus',
  'target_bonus',
  'try_fee',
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
  try_fee: ['رسوم القياس عند الباب', 'Try-at-the-door fee'],
  settlement: ['تسوية في المكتب', 'Settled at the office'],
  payout: ['سحب من المكتب', 'Collected at the office'],
  deposit: ['إيداع في البنك', 'Bank deposit'],
  adjustment: ['تصحيح', 'Adjustment'],
  claim: ['تعويض', 'Compensation'],
  launch_bonus: ['مكافأة البداية', 'Launch bonus'],
  target_bonus: ['مكافأة الهدف اليومي', 'Daily target bonus'],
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
/** The seller asks for their balance; it is paid in cash at the office. */
export const withdrawSchema = z.object({ requestId: requestIdSchema });
export const withdrawCancelSchema = z.object({ note: z.string().trim().min(3).max(200) });

/**
 * A seller's withdrawal: asked for in the app once orders are delivered, prepared by the
 * office, then collected in cash at the office.
 */
export const WITHDRAWAL_STATUSES = ['requested', 'ready', 'paid', 'cancelled'] as const;
export type WithdrawalStatus = (typeof WITHDRAWAL_STATUSES)[number];

export interface WithdrawalView {
  id: string;
  amount: Dirhams;
  status: WithdrawalStatus;
  requestedAt: string;
  readyAt: string | null;
  paidAt: string | null;
  cancelledAt: string | null;
  /** The office's reason, when it cancelled. */
  note: string | null;
}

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
  /** What Wasly owes the seller: from cash orders and from bank-transfer orders; negative when the seller owes fees. */
  cash: Dirhams;
  bank: Dirhams;
  /** Both together, debts taken off: what the seller can withdraw before today's limit. */
  available: Dirhams;
  /** What a withdrawal asked for now would be: the available balance within today's limit. */
  withdrawable: Dirhams;
  payoutMinimum: Dirhams;
  /** 0 = no limit. */
  dailyLimit: Dirhams;
  /** Asked for or ready at the office; only one at a time. */
  withdrawal: WithdrawalView | null;
  cashPoint: FinanceSettings['cashPoint'];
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

/** Midnight in Tripoli (UTC+2, no summer time) at the start of the day `at` falls in. */
export function tripoliDayStart(at = new Date()): Date {
  const t = new Date(at.getTime() + 2 * 3600_000);
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate()) - 2 * 3600_000);
}

/** What a seller can withdraw now: their balance, within what is left of today's limit (0 = no limit). */
export function withdrawableNow(available: number, dailyLimit: number, takenToday: number): number {
  const left = dailyLimit > 0 ? Math.max(0, dailyLimit - takenToday) : Infinity;
  return Math.max(0, Math.min(available, left));
}

/* ---- Launch bonuses for drivers, set by the super admin ---- */

export const driverIncentivesSchema = z.object({
  enabled: z.boolean(),
  /** The last day bonuses count (YYYY-MM-DD, Tripoli); empty = until turned off. */
  endsOn: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .or(z.literal('')),
  /** Extra money on each of a new driver's first deliveries. */
  launch: z.object({ amount: z.number().int().min(0).max(lyd(100)), firstDeliveries: z.number().int().min(0).max(500) }),
  /** A one-off amount for reaching this many deliveries in one day. */
  daily: z.object({ deliveries: z.number().int().min(0).max(100), amount: z.number().int().min(0).max(lyd(500)) }),
});
export type DriverIncentives = z.infer<typeof driverIncentivesSchema>;

export const DEFAULT_INCENTIVES: DriverIncentives = {
  enabled: false,
  endsOn: '',
  launch: { amount: lyd(5), firstDeliveries: 20 },
  daily: { deliveries: 10, amount: lyd(30) },
};

/** What the driver's work screen shows while bonuses are on. */
export interface DriverIncentiveView {
  /** Bonus on each delivery, and how many bonus deliveries are left. */
  launch: { amount: Dirhams; left: number } | null;
  /** Today's target: deliveries done today, and whether the bonus is already earned. */
  daily: { target: number; done: number; amount: Dirhams; reached: boolean } | null;
  endsOn: string | null;
}
