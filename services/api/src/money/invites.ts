import { and, eq, sql } from 'drizzle-orm';
import { INVITE_MIN_CUSTOMERS, type InviteKind, type InviteStatus } from '@wasly/shared';
import type { Db } from '../db/database';
import { driverProfiles, invites, ledgerEntries, OrderRow, users } from '../db/schema';
import { post, sellerAccount, type Line, type Tx } from './ledger';

export type InviteRecord = typeof invites.$inferSelect;
/** Someone whose reward just arrived, for the notification once the delivery is saved. */
export type InvitePaid = { userId: string; kind: InviteKind; amount: number; side: 'inviter' | 'invitee' };

const DAY = 86_400_000;

/** Until when the new person can reach the target. A driver's days start once the office registers them. */
export function inviteDeadline(inv: Pick<InviteRecord, 'kind' | 'createdAt' | 'days'>, registeredAt: Date | null): Date | null {
  if (inv.kind === 'driver' && !registeredAt) return null;
  const from = Math.max(inv.createdAt.getTime(), registeredAt?.getTime() ?? 0);
  return new Date(from + inv.days * DAY);
}

export function inviteStatus(inv: InviteRecord, endsAt: Date | null, now = new Date()): InviteStatus {
  return inv.status === 'open' && endsAt && endsAt < now ? 'expired' : inv.status;
}

/**
 * The new person's deliveries that count: delivered in time, not to the inviter's phone and not
 * to their own. For a shop, also how many different customers they reached.
 */
export async function inviteProgress(db: Db | Tx, inv: InviteRecord, endsAt: Date | null): Promise<{ done: number; customers: number }> {
  const party = inv.kind === 'seller' ? sql`o.seller_id` : sql`o.driver_id`;
  const r = await db.execute<{ done: string; customers: string }>(sql`
    select count(*) as done, count(distinct o.recipient_phone) as customers
    from orders o
    where ${party} = ${inv.inviteeId}
      and o.delivered_at is not null and (o.status = 'delivered' or o.try_outcome = 'kept_some')
      and o.recipient_phone not in (select phone from users where id in (${inv.inviterId}, ${inv.inviteeId}))
      ${endsAt ? sql`and o.delivered_at <= ${endsAt}` : sql``}`);
  return { done: Number(r.rows[0]?.done ?? 0), customers: Number(r.rows[0]?.customers ?? 0) };
}

export const inviteReached = (inv: Pick<InviteRecord, 'kind' | 'deliveries'>, p: { done: number; customers: number }) =>
  p.done >= inv.deliveries && (inv.kind === 'driver' || p.customers >= Math.min(INVITE_MIN_CUSTOMERS, inv.deliveries));

/** The open invites of the people in this delivery, locked before any money moves so two deliveries can't both pay. */
export function lockInvites(tx: Tx, o: Pick<OrderRow, 'sellerId' | 'driverId'>): Promise<InviteRecord[]> {
  return tx
    .select()
    .from(invites)
    .where(and(eq(invites.status, 'open'), sql`${invites.inviteeId} in (${o.sellerId}, ${o.driverId ?? o.sellerId})`))
    .orderBy(invites.id)
    .for('update');
}

/** Pays both sides once, if the target is reached. Returns who was paid; null when not there yet. */
export async function settleInvite(tx: Tx, inv: InviteRecord, actorId: string | null): Promise<InvitePaid[] | null> {
  const [dp] = await tx.select({ at: driverProfiles.registeredAt }).from(driverProfiles).where(eq(driverProfiles.userId, inv.inviteeId));
  const endsAt = inviteDeadline(inv, dp?.at ?? null);
  if (!inviteReached(inv, await inviteProgress(tx, inv, endsAt))) return null;

  const [inviter] = await tx.select({ role: users.role, status: users.status }).from(users).where(eq(users.id, inv.inviterId));
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'invites:' + inv.inviterId}))`);
  const month = await tx.execute<{ n: string }>(sql`
    select count(*) as n from invites
    where inviter_id = ${inv.inviterId} and kind = ${inv.kind} and paid_inviter > 0
      and date_trunc('month', done_at at time zone 'Africa/Tripoli') = date_trunc('month', now() at time zone 'Africa/Tripoli')`);
  const canPay = inviter?.status === 'active' && Number(month.rows[0]?.n ?? 0) < inv.monthlyMax;
  const toInviter = canPay ? inv.rewardInviter : 0;
  const toInvitee = inv.rewardInvitee;

  // A shop is paid in delivery credit; a driver's reward comes off the cash they owe.
  const line = (role: string | undefined, partyId: string, amount: number): Line => ({ account: role === 'driver' ? 'driver' : 'seller_credit', partyId, amount: -amount });
  await post(tx, { kind: 'invite_reward', actorId, note: inv.id }, [
    line(inviter?.role, inv.inviterId, toInviter),
    line(inv.kind, inv.inviteeId, toInvitee),
    { account: 'revenue', amount: toInviter + toInvitee },
  ]);
  await tx.update(invites).set({ status: 'done', doneAt: new Date(), paidInviter: toInviter, paidInvitee: toInvitee }).where(eq(invites.id, inv.id));
  return [
    { userId: inv.inviterId, kind: inv.kind, amount: toInviter, side: 'inviter' as const },
    { userId: inv.inviteeId, kind: inv.kind, amount: toInvitee, side: 'invitee' as const },
  ].filter((p) => p.amount > 0);
}

/** A shop's delivery credit left (dirhams). */
export async function shopCredit(db: Db | Tx, sellerId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<string>`coalesce(sum(${ledgerEntries.amount}), 0)` })
    .from(ledgerEntries)
    .where(and(eq(ledgerEntries.partyId, sellerId), eq(ledgerEntries.account, 'seller_credit')));
  return -Number(r?.n ?? 0);
}

/** The shop's credit pays what this order charged it: the delivery when the shop pays it, and any fee. */
export async function spendCredit(tx: Tx, o: OrderRow, actorId: string) {
  if ((await shopCredit(tx, o.sellerId)) <= 0) return;
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'credit:' + o.sellerId}))`);
  const credit = await shopCredit(tx, o.sellerId);
  if (credit <= 0) return;
  const fees = await tx.execute<{ n: string }>(sql`
    select coalesce(sum(amount), 0) as n from ledger_entries
    where order_id = ${o.id} and party_id = ${o.sellerId} and account in ('seller_cash', 'seller_bank')
      and kind in ('waiting_fee', 'return_fee', 'try_fee', 'cancellation_fee')`);
  const delivered = await tx.execute<{ n: string }>(sql`select count(*) as n from ledger_entries where order_id = ${o.id} and kind = 'delivery'`);
  const own = Number(delivered.rows[0]?.n ?? 0) > 0 && o.quote ? (o.feePayer === 'seller' ? o.quote.delivery : 0) + (o.quote.codFee ?? 0) : 0;
  const used = Math.min(credit, Number(fees.rows[0]?.n ?? 0) + own);
  if (used <= 0) return;
  await post(tx, { kind: 'credit_used', orderId: o.id, actorId }, [
    { account: 'seller_credit', partyId: o.sellerId, amount: used },
    { account: sellerAccount(o), partyId: o.sellerId, amount: -used },
  ]);
}
