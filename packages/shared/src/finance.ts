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
  /** Libyan banks by their three-digit code in the IBAN; names the shops' accounts. */
  banks: z
    .array(z.object({ code: z.string().regex(/^\d{3}$/), name: z.string().trim().min(2).max(80) }))
    .max(80),
  /** The columns of the bank file for a payout batch, in order; set from the bank's template. */
  bankFile: z.object({
    columns: z
      .array(z.object({ header: z.string().trim().min(1).max(40), field: z.enum(['iban', 'name', 'amount', 'reference', 'bankCode', 'date']) }))
      .min(1)
      .max(12),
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
  banks: [],
  bankFile: {
    columns: [
      { header: 'IBAN', field: 'iban' },
      { header: 'Name', field: 'name' },
      { header: 'Amount', field: 'amount' },
      { header: 'Reference', field: 'reference' },
    ],
  },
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
export const LEDGER_ACCOUNTS = ['driver', 'seller_cash', 'seller_bank', 'revenue', 'cash_desk', 'bank', 'transfers', 'payouts_pending', 'seller_credit'] as const;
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
  /** Bank payouts: the money leaves the shop's balance at the request and waits in "payouts on the way". */
  'payout_requested',
  'payout_sent',
  /** Back to the shop: a rejected request, or a transfer the bank returned. */
  'payout_returned',
  'payout_fee',
  /** An invite reached its target: delivery credit for a shop, money off the cash owed for a driver. */
  'invite_reward',
  /** A shop's delivery credit paying for a delivery or a fee. */
  'credit_used',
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
  payout_requested: ['طلب سحب', 'Withdrawal requested'],
  payout_sent: ['حوالة مرسلة', 'Transfer sent'],
  payout_returned: ['رجوع مبلغ', 'Money returned'],
  payout_fee: ['رسوم حوالة', 'Transfer fee'],
  invite_reward: ['مكافأة دعوة', 'Invite reward'],
  credit_used: ['من رصيد التوصيل', 'From delivery credit'],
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
/**
 * The seller asks for money: in cash at the office (all of it, as before, or an amount) or,
 * while bank payouts are on for the shop, to its bank account.
 */
export const withdrawSchema = z.object({
  requestId: requestIdSchema,
  channel: z.enum(PAYOUT_CHANNELS).optional(),
  /** Leave out for all of it. */
  amount: z.number().int().positive().optional(),
});
export const payoutRejectSchema = z.object({ note: z.string().trim().min(3).max(200) });
export const withdrawCancelSchema = z.object({ note: z.string().trim().min(3).max(200) });

/**
 * A seller's withdrawal: asked for in the app once orders are delivered, prepared by the
 * office, then collected in cash at the office.
 */
/**
 * Cash: requested → ready → paid, or cancelled.
 * Bank: requested → approved → in_batch → sent → paid (found on the bank statement),
 * or rejected before it is sent, or returned by the bank after.
 */
export const WITHDRAWAL_STATUSES = ['requested', 'ready', 'paid', 'cancelled', 'approved', 'in_batch', 'sent', 'rejected', 'returned'] as const;
export type WithdrawalStatus = (typeof WITHDRAWAL_STATUSES)[number];
/** A bank payout's steps still ahead of the bank; the money already sits in "payouts on the way". */
export const BANK_PAYOUT_OPEN: WithdrawalStatus[] = ['requested', 'approved', 'in_batch', 'sent'];

export interface WithdrawalView {
  id: string;
  amount: Dirhams;
  status: WithdrawalStatus;
  /** Missing on an older server: cash. */
  channel?: PayoutChannel;
  /** The transfer fee taken from the balance (bank only). */
  fee?: Dirhams;
  /** The bank account's last four digits. */
  account?: string | null;
  preparedAt?: string | null;
  approvedAt?: string | null;
  sentAt?: string | null;
  /** Big amounts: the super admin's approval is still needed. */
  needsSecond?: boolean;
  /** Why a person must look at it before it is approved (a new shop, an unusual amount). */
  flags?: string[];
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
  /** Delivery credit from invites: pays for deliveries and fees, never withdrawn. Missing on an older server. */
  deliveryCredit?: Dirhams;
  payoutMinimum: Dirhams;
  /** 0 = no limit. */
  dailyLimit: Dirhams;
  /** Asked for or ready at the office; only one at a time. */
  withdrawal: WithdrawalView | null;
  /** The balance in its parts; only while bank payouts are on for the shop. */
  split?: SellerSplit;
  /** Bank payouts, while they are on for the shop. */
  bankPayout?: {
    /** The most a bank payout asked for now can be, the fee taken off. */
    available: Dirhams;
    /** The fee for the next transfer this week. */
    fee: Dirhams;
    account: import('./iban').BankAccountView | null;
    payouts: WithdrawalView[];
    /** Transfers left free this week. */
    freeLeft: number;
    /** Only while weekly payouts are on for the shop. */
    auto?: AutoPayout;
  };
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
/**
 * A shop's money, split into its parts. Each delivered order's credit sits in one part only:
 * with the driver (cash the driver has not handed in yet) first, then clearing (inside the
 * claims hold). What is left of the balance, less anything held, is available.
 */
export interface SellerSplitOrder {
  /** What the order put in the shop's balance, fees taken off (dirhams). */
  credit: Dirhams;
  /** Cash order delivered after its driver's last settlement. */
  withDriver: boolean;
  /** Delivered within the claims hold. */
  clearing: boolean;
}

export interface SellerSplit {
  available: Dirhams;
  withDriver: Dirhams;
  clearing: Dirhams;
  held: Dirhams;
  /** Asked for and not paid yet. */
  onTheWay: Dirhams;
  /** The shop owes Wasly (fees beyond its balance). */
  owed: Dirhams;
}

export function splitSellerMoney(balance: Dirhams, list: SellerSplitOrder[], held: Dirhams, onTheWay: Dirhams): SellerSplit {
  let withDriver = 0;
  let clearing = 0;
  for (const o of list) {
    if (o.credit <= 0) continue;
    if (o.withDriver) withDriver += o.credit;
    else if (o.clearing) clearing += o.credit;
  }
  return {
    available: Math.max(0, balance - withDriver - clearing - held),
    withDriver,
    clearing,
    held,
    onTheWay,
    owed: Math.max(0, -balance),
  };
}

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

/* ---- Payout batches and the bank file ---- */

export type BankFileField = FinanceSettings['bankFile']['columns'][number]['field'];
export const BATCH_STATUSES = ['closed', 'sent'] as const;
export type BatchStatus = (typeof BATCH_STATUSES)[number];

/** The reference written on a bank payout, and looked for on the bank statement. */
export function payoutRef(id: string): string {
  return `WP${id.replace(/-/g, '').slice(0, 8).toUpperCase()}`;
}

export const batchSentSchema = z.object({
  bankRef: z.string().trim().min(1).max(80),
  note: z.string().trim().max(300).optional(),
});

export interface BankFileRow {
  iban: string;
  name: string;
  /** Dirhams. */
  amount: Dirhams;
  reference: string;
}

/** A CSV the bank's bulk upload takes, in the columns set in Settings. Amounts in dinars with three decimals. */
export function bankFileCsv(rows: BankFileRow[], columns: FinanceSettings['bankFile']['columns'], date: string): string {
  const cell = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const value = (r: BankFileRow, f: BankFileField) =>
    f === 'iban' ? r.iban : f === 'name' ? r.name : f === 'amount' ? (r.amount / 1000).toFixed(3) : f === 'reference' ? r.reference : f === 'bankCode' ? r.iban.slice(4, 7) : date;
  return [columns.map((c) => cell(c.header)).join(','), ...rows.map((r) => columns.map((c) => cell(value(r, c.field))).join(','))].join('\r\n') + '\r\n';
}

export interface PayoutBatchView {
  id: string;
  number: number;
  status: BatchStatus;
  count: number;
  total: Dirhams;
  closedAt: string;
  sentAt: string | null;
  bankRef: string | null;
  note: string | null;
  /** Wasly's bank balance in the books now. */
  bankBalance: Dirhams;
  /** Cash at the desk now. */
  deskCash: Dirhams;
  /** Deposit this much desk cash first, when the bank balance is short. */
  depositFirst: Dirhams;
  payouts: (WithdrawalView & { sellerId: string; shop: string | null; holderName: string | null; iban: string | null; reference: string })[];
}

/* ---- Automatic weekly payouts ---- */

/** The shop's weekly payout: on its day, everything available above what it keeps goes to its bank. */
export const autoPayoutSchema = z.object({
  on: z.boolean(),
  /** 0 = Sunday … 6 = Saturday, Tripoli. */
  day: z.number().int().min(0).max(6),
  /** Left in the balance (dirhams). */
  keep: z.number().int().min(0).max(100_000_000),
});
export type AutoPayout = z.infer<typeof autoPayoutSchema>;
export const DEFAULT_AUTO_PAYOUT: AutoPayout = { on: false, day: 0, keep: 0 };

/** Why a bank payout waits for a person: a new shop's first, or far above the shop's usual. */
export const PAYOUT_FLAGS = ['new_shop', 'unusual_amount'] as const;
export type PayoutFlag = (typeof PAYOUT_FLAGS)[number];

/* ---- Statement download and receipts ---- */

/** The shop asks for a short-lived link: its statement for a date range, or one withdrawal's receipt. */
export const sellerDocLinkSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('statement'),
    /** Tripoli dates, YYYY-MM-DD; left out: the last 30 days. */
    from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  }),
  z.object({ kind: z.literal('receipt'), id: z.string().uuid() }),
]);
export type SellerDocLink = z.infer<typeof sellerDocLinkSchema>;

/** How long a statement or receipt link works. */
export const SELLER_DOC_LINK_MINUTES = 30;

export interface SellerReceiptView {
  kind: 'receipt';
  shop: string;
  reference: string;
  channel: PayoutChannel;
  amount: Dirhams;
  fee: Dirhams;
  status: WithdrawalStatus;
  /** Bank only: the holder and the account's last four digits. */
  holderName: string | null;
  account: string | null;
  requestedAt: string;
  /** Handed over at the office, or arrived at the bank. */
  paidAt: string | null;
  sentAt: string | null;
}

export interface SellerStatementView {
  kind: 'statement';
  shop: string;
  from: string;
  to: string;
  lines: StatementLine[];
  /** Money in and money out over the range (dirhams, positive). */
  totalIn: Dirhams;
  totalOut: Dirhams;
}

export type SellerDocView = SellerReceiptView | SellerStatementView;
