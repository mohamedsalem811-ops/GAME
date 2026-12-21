import { and, eq, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { LedgerAccount, LedgerKind, percentOf, PricingSettings, returnFee, waitingFee } from '@wasly/shared';
import type { Db } from '../db/database';
import { driverProfiles, ledgerEntries, OrderRow } from '../db/schema';

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type Line = { account: LedgerAccount; partyId?: string | null; amount: number };
export interface Posting {
  kind: LedgerKind;
  orderId?: string | null;
  actorId?: string | null;
  ref?: string | null;
  note?: string | null;
  at?: Date;
}

/**
 * Writes one transaction. Its lines must add up to zero; lines on the same
 * account and party are merged. Each order's delivery or fee is posted once:
 * posting it again does nothing. Drivers' cash totals move in the same transaction.
 */
export async function post(tx: Tx, p: Posting, lines: Line[]): Promise<string | null> {
  const merged = new Map<string, Line>();
  for (const l of lines) {
    const key = `${l.account}:${l.partyId ?? ''}`;
    const prev = merged.get(key);
    merged.set(key, { ...l, amount: (prev?.amount ?? 0) + Math.round(l.amount) });
  }
  const list = [...merged.values()].filter((l) => l.amount !== 0);
  if (!list.length) return null;
  const sum = list.reduce((s, l) => s + l.amount, 0);
  if (sum !== 0) throw new Error(`Unbalanced ${p.kind}: ${sum}`);
  if (p.orderId && p.kind !== 'adjustment' && p.kind !== 'claim') {
    const done = await tx
      .select({ id: ledgerEntries.id })
      .from(ledgerEntries)
      .where(and(eq(ledgerEntries.orderId, p.orderId), eq(ledgerEntries.kind, p.kind)))
      .limit(1);
    if (done.length) return null;
  }
  const txId = randomUUID();
  const at = p.at ?? new Date();
  await tx.insert(ledgerEntries).values(
    list.map((l) => ({
      txId,
      kind: p.kind,
      account: l.account,
      partyId: l.partyId ?? null,
      orderId: p.orderId ?? null,
      amount: l.amount,
      actorId: p.actorId ?? null,
      ref: p.ref ?? null,
      note: p.note ?? null,
      createdAt: at,
    })),
  );
  for (const l of list) {
    if (l.account !== 'driver' || !l.partyId) continue;
    // The deadline to hand cash in runs from when the driver started owing, not from the latest delivery.
    await tx
      .update(driverProfiles)
      .set({
        cashOwed: sql`${driverProfiles.cashOwed} + ${l.amount}`,
        cashOwedSince: sql`case when ${driverProfiles.cashOwed} + ${l.amount} > 0
          then (case when ${driverProfiles.cashOwed} > 0 then ${driverProfiles.cashOwedSince} else ${at} end)
          else null end`,
      })
      .where(eq(driverProfiles.userId, l.partyId));
  }
  return txId;
}

/** Bank-transfer orders are paid out by bank; everything else in cash. */
export const sellerAccount = (o: OrderRow): LedgerAccount => (o.paymentMethod === 'transfer' ? 'seller_bank' : 'seller_cash');

/**
 * A fee the seller pays, shared with the driver who did the work at the
 * driver's usual share; the rest is Wasly's.
 */
export function feeLines(o: OrderRow, fee: number, pricing: PricingSettings, driverId: string | null): Line[] {
  if (fee <= 0) return [];
  const share = driverId ? percentOf(fee, pricing.driverSharePercent) : 0;
  return [
    { account: sellerAccount(o), partyId: o.sellerId, amount: fee },
    ...(driverId ? [{ account: 'driver' as const, partyId: driverId, amount: -share }] : []),
    { account: 'revenue', amount: -(fee - share) },
  ];
}

/** The delivery: the money the recipient paid, split between the seller, the driver and Wasly. */
export function deliveryLines(o: OrderRow): Line[] {
  const q = o.quote!;
  const inflow: Line =
    o.paymentMethod === 'transfer'
      ? { account: 'transfers', amount: q.recipientPays }
      : { account: 'driver', partyId: o.driverId, amount: q.driverCollects };
  return [
    inflow,
    { account: 'driver', partyId: o.driverId, amount: -q.driverShare },
    { account: sellerAccount(o), partyId: o.sellerId, amount: -q.sellerReceives },
    { account: 'revenue', amount: -q.platformKeeps },
  ];
}

const minutes = (from: Date | null, to: Date | null) => (from && to ? Math.max(0, (to.getTime() - from.getTime()) / 60_000) : 0);

/** Waiting past the free minutes at the seller and at the recipient, each counted on its own. */
export function waitingFeeFor(o: OrderRow, end: Date | null, pricing: PricingSettings): number {
  // The minutes the shop paid for as a try-on wait are not waiting too.
  const tried = o.tryStartedAt && o.tryMinutes ? o.tryMinutes : 0;
  return waitingFee(Math.floor(minutes(o.arrivedPickupAt, o.pickedUpAt)), pricing) + waitingFee(Math.floor(Math.max(0, minutes(o.arrivedDropAt, end) - tried)), pricing);
}

/** The try-at-the-door wait, charged once the customer has tried it on, whatever they kept. */
export function tryFeeFor(o: OrderRow): number {
  return o.tryStartedAt && o.tryFee ? o.tryFee : 0;
}

export function returnFeeFor(o: OrderRow, pricing: PricingSettings): number {
  return o.quote ? returnFee(o.quote.delivery, pricing) : 0;
}
