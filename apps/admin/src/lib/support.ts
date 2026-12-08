import type { ChatRole } from '@wasly/shared';

/** Who can see the support desk, answer it, and decide claims (the API checks the same). */
export const SUPPORT_ROLES: string[] = ['super_admin', 'admin', 'dispatcher', 'support', 'finance'];
export const REPLY_ROLES: string[] = ['super_admin', 'admin', 'dispatcher', 'support'];
export const CLAIM_ROLES: string[] = ['super_admin', 'admin', 'finance'];

export const OPENER_LABEL: Record<ChatRole, [string, string]> = {
  seller: ['تاجر', 'Seller'],
  driver: ['سائق', 'Driver'],
  recipient: ['مستلم', 'Recipient'],
  staff: ['وصّلي', 'Wasly'],
};

export const STATUS_CLASS = { open: 'waiting', waiting: 'info', resolved: 'done' } as const;
export const CLAIM_CLASS = { pending: 'waiting', approved: 'done', rejected: 'problem' } as const;
