import { z } from 'zod';

/**
 * The blanks the company lawyer fills in, from admin Settings. Until a value is set, the public
 * terms and privacy pages show "[يحدده المحامي]" in its place.
 */
/** A clause the lawyer writes, in both languages. Until it is written, the terms page leaves it out. */
export const legalClauseSchema = z.object({ ar: z.string().trim().min(1).max(3000), en: z.string().trim().min(1).max(3000) });
export type LegalClause = z.infer<typeof legalClauseSchema>;

export const legalSettingsSchema = z.object({
  /** The most we pay for one damaged or lost parcel, in dirhams (1 LYD = 1000). Null until the lawyer sets it. */
  compensationCap: z.number().int().min(1000).max(100_000_000).nullable(),
  /** How many years financial records (orders, money, receipts, signatures) are kept, as the law requires. */
  recordsYears: z.number().int().min(1).max(50).nullable(),
  /**
   * The terms' version. Raising it asks every seller to accept the terms again before their next order.
   * It only goes up.
   */
  termsVersion: z.number().int().min(1).max(10_000),
  /** Clauses for the newer services: fragile packaging and trying on at the door. */
  clauses: z
    .object({ fragile: legalClauseSchema.nullable().default(null), tryAtDoor: legalClauseSchema.nullable().default(null) })
    .default({ fragile: null, tryAtDoor: null }),
});
export type LegalSettings = z.infer<typeof legalSettingsSchema>;

export const DEFAULT_LEGAL_SETTINGS: LegalSettings = { compensationCap: null, recordsYears: null, termsVersion: 1, clauses: { fragile: null, tryAtDoor: null } };

/** Shown on the public pages in place of a blank the lawyer has not filled in yet. */
export const LAWYER_BLANK = { ar: '[يحدده المحامي]', en: '[to be set by the lawyer]' };

/** A seller accepting the terms, from the app. The version is the one the app showed them. */
export const acceptTermsSchema = z.object({ version: z.number().int().min(1) });

/** What the seller app needs to know before letting a seller place an order. */
export interface TermsStatus {
  version: number;
  acceptedVersion: number | null;
  acceptedAt: string | null;
  needed: boolean;
}
