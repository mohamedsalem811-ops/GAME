import { z } from 'zod';
import { CLIENT_APPS, ROLES } from './roles';
import { normalizeLibyanPhone } from './phone';

export const OTP_LENGTH = 6;

export const phoneSchema = z
  .string()
  .transform((value, ctx) => {
    const normalized = normalizeLibyanPhone(value);
    if (!normalized) {
      ctx.addIssue({ code: 'custom', message: 'invalid_phone' });
      return z.NEVER;
    }
    return normalized;
  });

export const requestOtpSchema = z.object({
  phone: phoneSchema,
  app: z.enum(CLIENT_APPS),
});
export type RequestOtpInput = z.input<typeof requestOtpSchema>;

export const verifyOtpSchema = z.object({
  phone: phoneSchema,
  app: z.enum(CLIENT_APPS),
  code: z.string().regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), 'invalid_code'),
});
export type VerifyOtpInput = z.input<typeof verifyOtpSchema>;

export const refreshSchema = z.object({ refreshToken: z.string().min(10) });

export const userSchema = z.object({
  id: z.string(),
  phone: z.string(),
  name: z.string().nullable(),
  role: z.enum(ROLES),
  status: z.enum(['active', 'pending', 'suspended']),
});
export type PublicUser = z.infer<typeof userSchema>;

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  user: PublicUser;
}

/** Error codes the API returns; clients translate them. */
export const API_ERRORS = [
  'invalid_phone',
  'invalid_code',
  'code_expired',
  'too_many_attempts',
  'too_many_requests',
  'sms_failed',
  'not_allowed_in_app',
  'account_suspended',
  'unauthorized',
  'invalid_input',
  'not_found',
  'outside_service_area',
  'no_price',
  'cod_too_high',
  'too_many_pieces',
  'vehicle_too_small',
  'cannot_cancel',
  'zones_exist',
  'zones_in_use',
  'invalid_photo',
  'driver_incomplete',
  'already_registered',
  'driver_not_active',
  'contract_needed',
  'driver_paused',
  'terms_needed',
  'offer_gone',
  'driver_busy',
  'driver_has_order',
  'already_assigned',
  'not_online',
  'wrong_step',
  'wrong_code',
  'cash_not_confirmed',
  'fail_locked',
  'contract_changed',
  'cannot_rate',
  'chat_closed',
  'claim_decided',
  'claim_not_allowed',
  'invalid_voice',
  'amount_too_high',
  'no_payout_account',
  'transfer_not_confirmed',
  'already_done',
  /** Client only: a step saved on the phone not sent because an earlier one of the same order was refused. */
  'after_refused',
  'below_payout_minimum',
  'withdrawal_open',
  'nothing_to_withdraw',
  'daily_limit_reached',
  'pin_locked',
  'driver_carrying',
  'staff_is_customer',
  'staff_self',
  'last_super_admin',
  'forbidden',
  'claim_too_high',
  'order_not_returned',
  'too_far_from_stop',
  'in_progress',
  'balance_not_settled',
  'has_active_orders',
] as const;
export type ApiErrorCode = (typeof API_ERRORS)[number];

/**
 * Store review access: the App Store and Google Play reviewers cannot receive a Libyan SMS, so
 * up to two listed phones log in with a fixed code until a date. The super admin sets it for a
 * review and it switches itself off. Rate limits still apply.
 */
export const storeReviewSchema = z.object({
  phones: z.array(phoneSchema).max(2),
  code: z
    .string()
    .regex(/^\d{6}$/)
    // Not an easy code: no single repeated digit, no 123456 / 654321.
    .refine((c) => !/^(\d)\1{5}$/.test(c) && c !== '123456' && c !== '654321', 'weak_code')
    .or(z.literal('')),
  /** The last day it works (YYYY-MM-DD, Tripoli). At most 60 days ahead. */
  until: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal('')),
});
export type StoreReviewSettings = z.infer<typeof storeReviewSchema>;
export const EMPTY_STORE_REVIEW: StoreReviewSettings = { phones: [], code: '', until: '' };
