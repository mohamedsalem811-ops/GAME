import { formatLyd, KIND_LABEL, type FinanceSettings, type StatementLine, type WithdrawalView } from '@wasly/shared';
import type { L } from './text';

/** GET /admin/money */
export interface MoneyOverview {
  settings: FinanceSettings;
  withdrawals: (WithdrawalView & { sellerId: string; name: string | null; phone: string; shop: string | null })[];
  accounts: { cashDesk: number; bank: number; driversHold: number; owedToSellers: number; transfersHeld: number; deliveryCredit?: number; revenue: number };
  drivers: { id: string; name: string | null; phone: string; owed: number; dueBy: string | null; blocked: 'limit' | 'late' | null }[];
  sellers: {
    id: string;
    name: string | null;
    phone: string;
    shop: string | null;
    cash: number;
    bank: number;
    payable: { cash: number; bank: number };
    due: boolean;
  }[];
  transfers: {
    id: string;
    code: string;
    shop: string | null;
    recipientName: string;
    recipientPhone: string;
    amount: number;
    status: string;
    confirmedAt: string | null;
    ref: string | null;
    createdAt: string;
    action: 'confirm' | 'refund';
  }[];
  checks: { total: number; unbalanced: string[]; driverMismatch: string[]; unposted: string[]; ok: boolean };
}

export const kindLabel = (L: L, k: StatementLine['kind']) => L(...KIND_LABEL[k]);

/** Money with a sign, for statements: +12.500 LYD / −3.000 LYD. */
export const signed = (n: number) => (n > 0 ? '+' : n < 0 ? '−' : '') + formatLyd(Math.abs(n));

export const whenTripoli = (lang: string, at: string, withTime = true) =>
  new Date(at).toLocaleString(lang === 'ar' ? 'ar-LY' : 'en-GB', {
    timeZone: 'Africa/Tripoli',
    day: 'numeric',
    month: 'short',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : { weekday: 'long' }),
  });

/** Dinars typed in a form, to dirhams; null when it isn't a number. */
export function toDirhams(text: string): number | null {
  const n = Number(text.replace(',', '.').trim());
  return Number.isFinite(n) && text.trim() !== '' ? Math.round(n * 1000) : null;
}

/** Staff who see the money pages. */
export const MONEY_ROLES = ['super_admin', 'admin', 'finance'];
