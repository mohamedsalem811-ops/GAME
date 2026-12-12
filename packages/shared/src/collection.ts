import { z } from 'zod';

/**
 * Collecting cash a driver holds in trust and did not hand in on time (contract, clause 6).
 *
 * When the hand-in deadline passes, the driver is already blocked from orders and a case opens with
 * notice 1. Notice 2 follows after `gapDays`, then notice 3, the final, which gives `finalDays` more.
 * Each notice goes by SMS and in the app, with its time recorded. Paying everything closes the case;
 * paying part does not, unless the office records a payment plan. When the final notice runs out, the
 * driver is suspended and the case is ready for legal action.
 */
export const COLLECTION_STATUSES = ['notices', 'plan', 'ready', 'lawyer', 'settled'] as const;
export type CollectionStatus = (typeof COLLECTION_STATUSES)[number];

export const collectionSettingsSchema = z.object({
  /** Days between notice 1 and 2, and between 2 and 3. */
  gapDays: z.number().int().min(1).max(30),
  /** Days the final notice gives before the case is ready for legal action. */
  finalDays: z.number().int().min(1).max(30),
});
export type CollectionSettings = z.infer<typeof collectionSettingsSchema>;
export const DEFAULT_COLLECTION_SETTINGS: CollectionSettings = { gapDays: 3, finalDays: 3 };

export interface CollectionNoticeView {
  number: 1 | 2 | 3;
  sentAt: string;
  /** What the driver owed when it was sent, in dirhams. */
  amount: number;
  /** For the final notice: the last day to pay before legal action. */
  deadline: string | null;
  /** Whether the SMS went out (it is still recorded in the app if not). */
  smsSent: boolean;
}

/** What the driver app shows about an open case. */
export interface DriverCollectionView {
  status: CollectionStatus;
  owed: number;
  notices: CollectionNoticeView[];
  plan: string | null;
}

export interface CollectionCaseRow {
  id: string;
  number: number;
  driverId: string;
  driverName: string | null;
  driverPhone: string;
  status: CollectionStatus;
  openedAt: string;
  /** Owed when the case opened, and now. */
  amountAtOpen: number;
  owedNow: number;
  noticesSent: number;
  lastNoticeAt: string | null;
  /** When the next notice, or the move to "ready for legal action", is due. Null on a plan or once ready. */
  nextAt: string | null;
  updatedAt: string;
}

export const collectionPlanSchema = z.object({ note: z.string().trim().min(3).max(1000) });
export const collectionNoteSchema = z.object({ note: z.string().trim().min(3).max(1000) });

/** The SMS text of each notice, in Arabic: drivers read SMS in Arabic. Amounts already formatted. */
export function collectionNoticeSms(n: 1 | 2 | 3, amount: string, deadline: string | null): string {
  if (n === 1) return `وصّلي - تنبيه أول بالسداد: عليك أمانة تحصيل ${amount} د.ل فات موعد تسليمها. حسابك موقوف عن الطلبات حتى تسلّمها في المكتب.`;
  if (n === 2) return `وصّلي - تنبيه ثانٍ بالسداد: ما زالت عليك أمانة تحصيل ${amount} د.ل. سلّمها في المكتب في أقرب وقت لتجنب الإجراءات القانونية.`;
  return `وصّلي - تنبيه أخير: سلّم أمانة التحصيل ${amount} د.ل في المكتب قبل ${deadline}. بعدها يُوقف حسابك ونتخذ الإجراءات القانونية وفق العقد.`;
}

/** One line of the driver's account since they last owed nothing: an order's cash, or a receipt. */
export interface CollectionLine {
  at: string;
  kind: string;
  orderId: string | null;
  orderCode: string | null;
  /** Positive: cash the driver took for Wasly. Negative: paid in at the office, or earned. */
  amount: number;
  /** Receipt or bank reference. */
  ref: string | null;
  note: string | null;
}

export interface CollectionOrder {
  id: string;
  code: string;
  deliveredAt: string | null;
  recipientName: string;
  area: string | null;
  goodsAmount: number;
  /** Cash taken from the recipient for this order. */
  collected: number;
  photos: { kind: string; url: string }[];
}

/** Everything the lawyer needs for one case, printed as one statement. */
export interface CollectionStatement {
  case: CollectionCaseRow & {
    owedSince: string | null;
    planNote: string | null;
    planAt: string | null;
    readyAt: string | null;
    lawyerAt: string | null;
    lawyerNote: string | null;
    settledAt: string | null;
    settledNote: string | null;
  };
  driver: { name: string | null; phone: string; nationalId: string | null; licenceNumber: string | null; vehicle: string | null; plate: string | null; registeredAt: string | null };
  contract: { version: number; signedAt: string; signatureUrl: string; witnessedBy: string | null } | null;
  notices: (CollectionNoticeView & { text: string })[];
  lines: CollectionLine[];
  orders: CollectionOrder[];
  totals: { taken: number; paid: number; owed: number };
  generatedAt: string;
}
