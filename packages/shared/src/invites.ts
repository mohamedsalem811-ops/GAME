import { z } from 'zod';
import type { Dirhams } from './money';

/**
 * Invites: any shop or driver can invite a shop or a driver. The new person's type decides the
 * reward. Wasly pays both sides once the new person's real deliveries reach the target: a shop
 * in delivery credit (never withdrawable), a driver off the cash they owe.
 */
export const INVITE_KINDS = ['seller', 'driver'] as const;
export type InviteKind = (typeof INVITE_KINDS)[number];

const reward = z.number().int().min(0).max(1_000_000);
export const inviteRewardSchema = z.object({
  /** The reward's own switch: off = people can still invite, and no money is promised or paid. */
  enabled: z.boolean(),
  /** Dirhams (1 LYD = 1000). */
  inviter: reward,
  invitee: reward,
  /** Delivered orders the new person needs. */
  deliveries: z.number().int().min(1).max(500),
  /** Days to reach that number. */
  days: z.number().int().min(1).max(365),
  /** Rewards one inviter can get in a calendar month. */
  monthlyMax: z.number().int().min(1).max(1000),
  /** The last day to join with a reward (YYYY-MM-DD, Tripoli); empty = no end. */
  endsOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).or(z.literal('')),
});
export type InviteReward = z.infer<typeof inviteRewardSchema>;

export const inviteSettingsSchema = z.object({ seller: inviteRewardSchema, driver: inviteRewardSchema });
export type InviteSettings = z.infer<typeof inviteSettingsSchema>;

export const DEFAULT_INVITE_SETTINGS: InviteSettings = {
  seller: { enabled: false, inviter: 2000, invitee: 2000, deliveries: 5, days: 30, monthlyMax: 10, endsOn: '' },
  driver: { enabled: false, inviter: 2000, invitee: 2000, deliveries: 20, days: 30, monthlyMax: 10, endsOn: '' },
};

/** Whether someone joining today is promised a reward. */
export const inviteRewardOn = (r: InviteReward, today: string) => r.enabled && r.inviter + r.invitee > 0 && (!r.endsOn || today <= r.endsOn);

/** A code can be entered this long after joining. */
export const INVITE_ENTRY_DAYS = 7;
/** A new shop's orders must reach at least this many different customers (or the target, if smaller). */
export const INVITE_MIN_CUSTOMERS = 3;

/** No 0/O, 1/I/L: a code is read out over the phone. */
export const INVITE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export const INVITE_CODE_LENGTH = 6;
export const inviteCodeSchema = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase().replace(/[\s-]/g, ''))
  .refine((s) => s.length === INVITE_CODE_LENGTH && [...s].every((c) => INVITE_ALPHABET.includes(c)), 'invalid_input');
export const inviteEnterSchema = z.object({ code: inviteCodeSchema });
export const inviteReasonSchema = z.object({ reason: z.string().trim().min(3).max(200) });

export const INVITE_STATUSES = ['open', 'held', 'done', 'cancelled', 'expired'] as const;
export type InviteStatus = (typeof INVITE_STATUSES)[number];
export const INVITE_STATUS_LABEL: Record<InviteStatus, [string, string]> = {
  open: ['في الطريق', 'On the way'],
  held: ['قيد المراجعة', 'Being checked'],
  done: ['اكتملت', 'Reached'],
  cancelled: ['ملغاة', 'Cancelled'],
  expired: ['انتهى وقتها', 'Ran out of time'],
};

/** One invited person, as the inviter sees them: a first name or a shop name, never a phone. */
export interface InviteLine {
  id: string;
  name: string | null;
  kind: InviteKind;
  status: InviteStatus;
  done: number;
  needed: number;
  /** What the inviter gets, or got; 0 = no reward was promised. */
  reward: Dirhams;
  /** Reached, but over the month's limit: the inviter was not paid. */
  overLimit: boolean;
  endsAt: string | null;
  joinedAt: string;
}

/** GET /invites/me */
export interface MyInvites {
  /** The invite screen is on for this person. */
  on: boolean;
  code: string | null;
  url: string | null;
  /** What joining with a code earns today; null while the reward is off. */
  rewards: Record<InviteKind, Pick<InviteReward, 'inviter' | 'invitee' | 'deliveries' | 'days'> | null>;
  list: InviteLine[];
  /** This person's own delivery credit (shops). */
  credit: Dirhams;
  /** Joining with someone's code. */
  mine: {
    canEnter: boolean;
    /** The code on the "call me" form this person sent from an invite link. */
    suggested: string | null;
    joined: { from: string | null; status: InviteStatus; done: number; needed: number; reward: Dirhams; endsAt: string | null } | null;
  };
}

/** GET /public/invite/:code, for wasl.com.ly/i/CODE. */
export interface PublicInvite {
  code: string;
  from: string | null;
  rewards: MyInvites['rewards'];
}

/** One row of the dashboard's invite report. */
export interface InviteRow {
  id: string;
  kind: InviteKind;
  status: InviteStatus;
  inviter: { id: string; name: string | null; role: string };
  invitee: { id: string; name: string | null };
  done: number;
  needed: number;
  rewardInviter: Dirhams;
  rewardInvitee: Dirhams;
  paidInviter: Dirhams | null;
  paidInvitee: Dirhams | null;
  reason: string | null;
  joinedAt: string;
  endsAt: string | null;
}
export interface InviteReport {
  totals: { joined: number; reached: number; paid: Dirhams; creditLeft: Dirhams };
  top: { id: string; name: string | null; role: string; joined: number; reached: number; paid: Dirhams }[];
  rows: InviteRow[];
}

/** What to send a friend, with the link. */
export function inviteMessage(lang: 'ar' | 'en', url: string, code: string, rewards: MyInvites['rewards']): string {
  const r = rewards.seller ?? rewards.driver;
  const gift = r && r.invitee > 0 ? r.invitee / 1000 : 0;
  return lang === 'ar'
    ? `جرّب وصّلي: توصيل فوري داخل طرابلس.${gift ? ` سجّل برمزي ${code} ولك ${gift} د.ل بعد أول توصيلاتك.` : ` رمزي: ${code}.`}\n${url}`
    : `Try Wasly: instant delivery in Tripoli.${gift ? ` Join with my code ${code} and get LYD ${gift} after your first deliveries.` : ` My code: ${code}.`}\n${url}`;
}
