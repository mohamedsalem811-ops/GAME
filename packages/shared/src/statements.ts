import { z } from 'zod';
import type { Dirhams } from './money';

/**
 * Bank statements: finance uploads the bank's file (CSV or Excel) and maps its columns once per bank.
 * Payouts are found by their reference (WP…) and amount; customer transfers by the order code (WS-…).
 */
export const statementMappingSchema = z
  .object({
    /** The bank, so the mapping is kept for its next statement. */
    name: z.string().trim().min(2).max(60),
    /** The row holding the column names, from 1. */
    headerRow: z.number().int().min(1).max(30).default(1),
    date: z.string().trim().min(1).max(60),
    description: z.string().trim().min(1).max(60),
    reference: z.string().trim().max(60).optional(),
    /** One column with signed amounts (money in is positive)… */
    amount: z.string().trim().max(60).optional(),
    /** …or two columns. */
    credit: z.string().trim().max(60).optional(),
    debit: z.string().trim().max(60).optional(),
  })
  .refine((m) => !!m.amount || !!m.credit || !!m.debit, 'amount_column');
export type StatementMapping = z.output<typeof statementMappingSchema>;

/** other: looked at by finance, nothing to match (bank charges, a deposit). */
export const STATEMENT_MATCHES = ['payout', 'transfer', 'returned', 'other'] as const;
export type StatementMatch = (typeof STATEMENT_MATCHES)[number];

export interface StatementLineView {
  id: string;
  date: string;
  description: string;
  reference: string | null;
  /** Money in is positive, out negative (dirhams). */
  amount: Dirhams;
  match: StatementMatch | null;
  /** The payout or order it was matched to. */
  matchId: string | null;
  matchLabel: string | null;
  /** Why it could not be matched by itself. */
  why: string | null;
}

export interface StatementUploadResult {
  statementId: string;
  lines: number;
  /** Lines already counted from an earlier upload. */
  repeated: number;
  payouts: number;
  transfers: number;
  unmatched: number;
}

const ARABIC_DIGITS = /[٠-٩]/g;

/** "1,234.500", "-50", "(12.5)", "١٢٣٫٥" → dirhams; null when it is not a number. */
export function parseStatementAmount(raw: unknown): Dirhams | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.round(raw * 1000) : null;
  if (typeof raw !== 'string') return null;
  let s = raw.trim().replace(ARABIC_DIGITS, (d) => String(d.charCodeAt(0) - 0x660)).replace(/٫/g, '.').replace(/[\s,]|LYD|د\.ل/g, '');
  if (!s) return null;
  let sign = 1;
  if (/^\(.*\)$/.test(s)) {
    sign = -1;
    s = s.slice(1, -1);
  }
  if (s.endsWith('-')) {
    sign = -1;
    s = s.slice(0, -1);
  }
  if (!/^[-+]?\d+(\.\d+)?$/.test(s)) return null;
  return Math.round(sign * Number(s) * 1000);
}

/** Payout references (WP + 8 letters and digits) in a line's text. */
export function findPayoutRefs(text: string): string[] {
  return [...new Set((text.toUpperCase().match(/WP[0-9A-F]{8}/g) ?? []))];
}

/** Order numbers written as WS-123, WS 123 or WS123. */
export function findOrderNumbers(text: string): number[] {
  return [...new Set([...text.toUpperCase().matchAll(/WS[\s-]?(\d{1,9})/g)].map((m) => Number(m[1])))];
}

/** Finance settles a line by hand: an order's transfer, a returned payout, or nothing to match. */
export const statementLineActionSchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('transfer'), orderCode: z.string().trim().min(2).max(20) }),
  z.object({ action: z.literal('returned'), payoutRef: z.string().trim().regex(/^WP[0-9A-Fa-f]{8}$/) }),
  z.object({ action: z.literal('other'), note: z.string().trim().min(3).max(200) }),
]);
