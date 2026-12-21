import { z } from 'zod';

/**
 * Libyan IBANs: "LY", two check digits, then 21 digits (bank 3, branch 3, account 15).
 * 25 characters in all, checked with the international mod-97 rule.
 */
export const LY_IBAN_LENGTH = 25;

export type IbanCheck =
  | { ok: true; iban: string; bankCode: string; branchCode: string }
  | { ok: false; reason: 'country' | 'length' | 'characters' | 'checksum' };

/** Spaces and dashes out, capitals. */
export function normalizeIban(raw: string): string {
  return raw.replace(/[\s-]/g, '').toUpperCase();
}

/** The remainder of the IBAN's number form after division by 97; 1 means it is right. */
function mod97(iban: string): number {
  const moved = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (const ch of moved) {
    const value = ch >= 'A' && ch <= 'Z' ? String(ch.charCodeAt(0) - 55) : ch;
    for (const d of value) rest = (rest * 10 + Number(d)) % 97;
  }
  return rest;
}

export function checkLibyanIban(raw: string): IbanCheck {
  const iban = normalizeIban(raw);
  if (!iban.startsWith('LY')) return { ok: false, reason: 'country' };
  if (iban.length !== LY_IBAN_LENGTH) return { ok: false, reason: 'length' };
  if (!/^LY\d{23}$/.test(iban)) return { ok: false, reason: 'characters' };
  if (mod97(iban) !== 1) return { ok: false, reason: 'checksum' };
  return { ok: true, iban, bankCode: iban.slice(4, 7), branchCode: iban.slice(7, 10) };
}

/** Groups of four, for reading aloud and on receipts. */
export function formatIban(iban: string): string {
  return normalizeIban(iban).replace(/(.{4})/g, '$1 ').trim();
}

/** Only the last four digits, for texts, logs and lists. */
export function maskIban(iban: string): string {
  const n = normalizeIban(iban);
  return `${n.slice(0, 2)}•• •••• ${n.slice(-4)}`;
}

/* ---- Shop bank accounts ---- */

/**
 * name_check: waiting for the office to match the account holder to the shop.
 * on_hold: the office stopped payouts to it (a returned transfer, a question).
 * verified: payouts can go to it once the hold time has passed.
 */
export const BANK_ACCOUNT_STATUSES = ['name_check', 'on_hold', 'verified', 'rejected'] as const;
export type BankAccountStatus = (typeof BANK_ACCOUNT_STATUSES)[number];

export const ibanSchema = z
  .string()
  .trim()
  .max(40)
  .refine((v) => checkLibyanIban(v).ok, 'iban');

export const bankAccountInputSchema = z.object({
  iban: ibanSchema,
  holderName: z.string().trim().min(3).max(120),
});

/** The shop's own change: also its password and the code sent by text. */
export const sellerBankAccountSchema = bankAccountInputSchema.extend({
  password: z.string().min(1).max(200),
  code: z.string().trim().regex(/^\d{4,8}$/),
});

export const bankAccountReviewSchema = z.object({
  status: z.enum(['verified', 'on_hold', 'rejected']),
  note: z.string().trim().max(300).optional(),
});

export interface BankAccountView {
  id: string;
  /** Whole only for the shop itself and finance; masked elsewhere. */
  iban: string;
  bankCode: string;
  /** From the bank list in Settings, when the code is on it. */
  bankName: string | null;
  holderName: string;
  status: BankAccountStatus;
  /** No bank payout before this. */
  holdUntil: string;
  /** Verified and past its hold: bank payouts can go to it now. */
  usable: boolean;
  note: string | null;
  createdAt: string;
  /** Set when a newer account took its place. */
  replacedAt: string | null;
}
