import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  adjustSchema,
  depositSchema,
  DRIVER_QR_PREFIX,
  DriverIncentives,
  DriverMoney,
  FinanceSettings,
  formatLyd,
  LedgerAccount,
  orderCode,
  PayoutChannel,
  payoutSchema,
  PricingSettings,
  SellerMoney,
  SellerSplit,
  splitSellerMoney,
  StatementLine,
  TransferInfo,
  WithdrawalView,
  withdrawableNow,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, driverProfiles, ledgerEntries, LedgerRow, OrderRow, orders, sellerProfiles, users, withdrawals } from '../db/schema';
import { PricingService } from '../pricing/pricing.service';
import { FeaturesService } from '../features/features.service';
import { SMS_SENDER, SmsSender } from '../sms/sms-sender';
import { deliveryLines, feeLines, Line, post, returnFeeFor, tryFeeFor, Tx, waitingFeeFor } from './ledger';
import { FINANCE_KEY, readFinanceSettings } from './finance-settings';
import { InvitePaid, lockInvites, settleInvite, shopCredit, spendCredit } from './invites';
import { incentiveView, INCENTIVES_KEY, postBonuses, readIncentives } from './incentives';

const TRIPOLI_MS = 2 * 3600_000;
const STATEMENT_LINES = 100;

/** Midnight in Tripoli, as a UTC instant, `days` ago (0 = today). */
function tripoliMidnight(now: Date, daysBack = 0) {
  const t = new Date(now.getTime() + TRIPOLI_MS);
  return new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate() - daysBack) - TRIPOLI_MS);
}

const receiptOf = (txId: string) => txId.slice(0, 8).toUpperCase();
const dinars = (d: number) => `${formatLyd(d)} د.ل`;

function withdrawalView(w: typeof withdrawals.$inferSelect): WithdrawalView {
  return {
    id: w.id,
    amount: w.paidAmount ?? w.amount,
    status: w.status,
    requestedAt: w.requestedAt.toISOString(),
    readyAt: w.readyAt?.toISOString() ?? null,
    paidAt: w.paidAt?.toISOString() ?? null,
    cancelledAt: w.cancelledAt?.toISOString() ?? null,
    note: w.note,
  };
}

/**
 * Money: postings from the delivery steps, the cash desk, bank transfers,
 * payouts and statements. Everything reads from the ledger.
 */
@Injectable()
export class FinanceService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    private readonly pricing: PricingService,
    @Inject(KV_STORE) private readonly kv: KvStore,
    private readonly features: FeaturesService,
  ) {}

  /**
   * Runs `fn` once per request id: a repeat while it runs or after it worked (a double click,
   * a retry) is refused. If it fails, the id is free again, so the corrected form can be sent.
   */
  async once<T>(kind: string, requestId: string | undefined, fn: () => Promise<T>): Promise<T> {
    if (!requestId) return fn();
    const key = `once:${kind}:${requestId}`;
    if ((await this.kv.incr(key, 24 * 3600)) > 1) throw new ApiError('already_done', HttpStatus.CONFLICT);
    try {
      return await fn();
    } catch (e) {
      await this.kv.del(key).catch(() => undefined);
      throw e;
    }
  }

  /* ---- Settings ---- */

  settings(): Promise<FinanceSettings> {
    return readFinanceSettings(this.db);
  }

  async updateSettings(actorId: string, value: FinanceSettings) {
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: FINANCE_KEY, value, updatedBy: actorId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actorId, updatedAt: new Date() } });
      await tx.insert(auditLog).values({ actorId, action: 'settings.finance', data: value });
    });
    return value;
  }

  /* ---- Launch bonuses for drivers ---- */

  incentives(): Promise<DriverIncentives> {
    return readIncentives(this.db);
  }

  async updateIncentives(actorId: string, value: DriverIncentives) {
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: INCENTIVES_KEY, value, updatedBy: actorId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actorId, updatedAt: new Date() } });
      await tx.insert(auditLog).values({ actorId, action: 'settings.incentives', data: value });
    });
    return value;
  }

  async driverIncentive(driverId: string) {
    return incentiveView(this.db, driverId, await this.incentives());
  }

  /* ---- Postings from the delivery steps, inside their transactions ---- */

  async rules(): Promise<{ pricing: PricingSettings; finance: FinanceSettings; incentives: DriverIncentives }> {
    const [pricing, finance, incentives] = await Promise.all([this.pricing.settings(), this.settings(), this.incentives()]);
    return { pricing, finance, incentives };
  }

  /** Returns any bonus the driver earned on top of their share, and the invite rewards this delivery completed. */
  async onDelivered(tx: Tx, o: OrderRow, actorId: string, r: Awaited<ReturnType<FinanceService['rules']>>) {
    const invites: InvitePaid[] = [];
    if (!o.quote || !o.driverId) return { launch: 0, target: 0, invites };
    const open = await lockInvites(tx, o);
    await post(tx, { kind: 'delivery', orderId: o.id, actorId }, deliveryLines(o));
    await post(tx, { kind: 'try_fee', orderId: o.id, actorId }, feeLines(o, tryFeeFor(o), r.pricing, o.driverId));
    if (r.finance.chargeWaiting) {
      await post(tx, { kind: 'waiting_fee', orderId: o.id, actorId }, feeLines(o, waitingFeeFor(o, o.deliveredAt, r.pricing), r.pricing, o.driverId));
    }
    const bonus = await postBonuses(tx, o, actorId, r.incentives);
    await spendCredit(tx, o, actorId);
    // After this order used its credit: a reward pays for the next deliveries.
    for (const inv of open) invites.push(...((await settleInvite(tx, inv, actorId)) ?? []));
    return { ...bonus, invites };
  }

  /** Back with the seller: the return fee, and any waiting. */
  async onReturned(tx: Tx, o: OrderRow, actorId: string, r: Awaited<ReturnType<FinanceService['rules']>>) {
    await post(tx, { kind: 'return_fee', orderId: o.id, actorId }, feeLines(o, returnFeeFor(o, r.pricing), r.pricing, o.driverId));
    await post(tx, { kind: 'try_fee', orderId: o.id, actorId }, feeLines(o, tryFeeFor(o), r.pricing, o.driverId));
    if (r.finance.chargeWaiting) {
      await post(tx, { kind: 'waiting_fee', orderId: o.id, actorId }, feeLines(o, waitingFeeFor(o, o.failedAt, r.pricing), r.pricing, o.driverId));
    }
    await spendCredit(tx, o, actorId);
  }

  /** A paid cancellation; the driver who was on the way gets their share. */
  async onCancelled(tx: Tx, o: OrderRow, fee: number, actorId: string) {
    if (fee <= 0) return;
    const pricing = await this.pricing.settings();
    await post(tx, { kind: 'cancellation_fee', orderId: o.id, actorId }, feeLines(o, fee, pricing, o.driverId));
    await spendCredit(tx, o, actorId);
  }

  /* ---- Drivers ---- */

  /** What the work screen and dispatch need: is the driver holding too much cash, or too long? */
  async driverBrief(driverId: string, s?: FinanceSettings) {
    s ??= await this.settings();
    const p = await this.db.query.driverProfiles.findFirst({ where: eq(driverProfiles.userId, driverId), columns: { cashOwed: true, cashOwedSince: true } });
    const owed = p?.cashOwed ?? 0;
    const dueBy = owed > 0 && p?.cashOwedSince ? new Date(p.cashOwedSince.getTime() + s.settlementHours * 3600_000) : null;
    const blocked: DriverMoney['blocked'] = owed > s.driverCashLimit ? 'limit' : dueBy && dueBy < new Date() ? 'late' : null;
    return { owed, limit: s.driverCashLimit, dueBy: dueBy?.toISOString() ?? null, blocked };
  }

  async driverMoney(driverId: string): Promise<DriverMoney> {
    const s = await this.settings();
    const brief = await this.driverBrief(driverId, s);
    const now = new Date();
    const [today, week, month] = await Promise.all([0, 6, 29].map((d) => this.earnings(driverId, tripoliMidnight(now, d))));
    const lines = await this.statement(['driver'], driverId, -1);
    return { ...brief, earnings: { today, week, month }, cashPoint: s.cashPoint, qr: `${DRIVER_QR_PREFIX}${driverId}`, lines };
  }

  /** The driver's share of deliveries since `from`, and of the fees they earned. */
  private async earnings(driverId: string, from: Date): Promise<number> {
    const [d] = await this.db.execute<{ n: string | null }>(sql`
      select coalesce(sum((quote->>'driverShare')::int), 0) as n from orders
      where driver_id = ${driverId} and status = 'delivered' and delivered_at >= ${from}`).then((r) => r.rows);
    const [f] = await this.db.execute<{ n: string | null }>(sql`
      select coalesce(sum(-amount), 0) as n from ledger_entries
      where account = 'driver' and party_id = ${driverId} and kind in ('cancellation_fee', 'return_fee', 'waiting_fee', 'try_fee', 'launch_bonus', 'target_bonus', 'invite_reward') and created_at >= ${from}`).then((r) => r.rows);
    return Number(d?.n ?? 0) + Number(f?.n ?? 0);
  }

  /**
   * The cash desk. A positive amount is cash the driver hands in; a negative one,
   * cash the office pays the driver. The driver gets a receipt by SMS.
   */
  async settle(actorId: string, driverId: string, amount: number, note?: string, requestId?: string) {
    const driver = await this.db.query.users.findFirst({ where: and(eq(users.id, driverId), eq(users.role, 'driver')) });
    if (!driver) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    const { receipt, owed } = await this.once('settle', requestId, () => this.db.transaction(async (tx) => {
      const [p] = await tx.select({ owed: driverProfiles.cashOwed }).from(driverProfiles).where(eq(driverProfiles.userId, driverId)).for('update');
      const before = p?.owed ?? 0;
      // Never take more than the driver holds, or pay more than Wasly owes them.
      if (amount > 0 ? amount > before : -amount > -before) throw new ApiError('amount_too_high', HttpStatus.UNPROCESSABLE_ENTITY);
      const txId = await post(tx, { kind: 'settlement', actorId, note: note ?? null }, [
        { account: 'driver', partyId: driverId, amount: -amount },
        { account: 'cash_desk', amount },
      ]);
      const receipt = receiptOf(txId!);
      await tx.update(ledgerEntries).set({ ref: receipt }).where(eq(ledgerEntries.txId, txId!));
      await tx.insert(auditLog).values({ actorId, action: 'money.settle', targetId: driverId, data: { amount, receipt } });
      return { receipt, owed: before - amount };
    }));
    const left = owed > 0 ? ` المتبقي عليك ${dinars(owed)}.` : owed < 0 ? ` لك عندنا ${dinars(-owed)}.` : ' لا شيء عليك الآن.';
    const text = amount > 0 ? `وصّلي: استلمنا منك ${dinars(amount)}.${left} إيصال ${receipt}` : `وصّلي: دفعنا لك ${dinars(-amount)}.${left} إيصال ${receipt}`;
    await this.sms.send(driver.phone, text).catch(() => undefined);
    return { receipt, owed };
  }

  /* ---- Sellers ---- */

  async sellerBalances(sellerId: string, tx: Tx | Db = this.db) {
    const rows = await tx
      .select({ account: ledgerEntries.account, n: sql<string>`coalesce(sum(${ledgerEntries.amount}), 0)` })
      .from(ledgerEntries)
      .where(and(eq(ledgerEntries.partyId, sellerId), inArray(ledgerEntries.account, ['seller_cash', 'seller_bank'])))
      .groupBy(ledgerEntries.account);
    const get = (a: LedgerAccount) => -Number(rows.find((r) => r.account === a)?.n ?? 0);
    return { cash: get('seller_cash'), bank: get('seller_bank') };
  }

  /** What can be paid now: a debt on one side comes off the other. */
  static payable(b: { cash: number; bank: number }) {
    const total = b.cash + b.bank;
    if (total <= 0) return { cash: 0, bank: 0 };
    const bank = Math.max(0, Math.min(b.bank, total));
    return { bank, cash: total - bank };
  }

  /**
   * The shop's balance in its parts. Looks back over the last 60 days of delivered orders:
   * a cash order is "with the driver" while its driver still owes cash and has not settled
   * since it was delivered; an order inside the claims hold is "clearing".
   */
  async sellerSplit(sellerId: string, tx: Tx | Db = this.db, now = new Date()): Promise<SellerSplit> {
    const { numbers } = await this.features.settings();
    const b = await this.sellerBalances(sellerId, tx);
    const since = new Date(now.getTime() - 60 * 86400_000);
    const lastSettle = sql<Date | null>`(select max(s.created_at) from ${ledgerEntries} s
      where s.kind = 'settlement' and s.account = 'driver' and s.party_id = ${orders.driverId})`;
    const rows = await tx
      .select({
        credit: sql<string>`-sum(${ledgerEntries.amount})`,
        method: orders.paymentMethod,
        deliveredAt: orders.deliveredAt,
        cashOwed: driverProfiles.cashOwed,
        lastSettle,
      })
      .from(ledgerEntries)
      .innerJoin(orders, eq(orders.id, ledgerEntries.orderId))
      .leftJoin(driverProfiles, eq(driverProfiles.userId, orders.driverId))
      .where(
        and(
          eq(ledgerEntries.partyId, sellerId),
          inArray(ledgerEntries.account, ['seller_cash', 'seller_bank']),
          isNotNull(orders.deliveredAt),
          sql`${orders.deliveredAt} > ${since}`,
        ),
      )
      .groupBy(orders.id, driverProfiles.cashOwed);
    const holdFrom = now.getTime() - numbers.claimsHoldHours * 3600_000;
    const list = rows.map((r) => {
      const at = new Date(r.deliveredAt!).getTime();
      const settled = r.lastSettle ? new Date(r.lastSettle).getTime() : 0;
      return {
        credit: Number(r.credit),
        withDriver: r.method === 'cash' && (r.cashOwed ?? 0) > 0 && at > settled,
        clearing: at > holdFrom,
      };
    });
    const [pending] = await tx
      .select({ n: sql<string>`coalesce(sum(${ledgerEntries.amount}), 0)` })
      .from(ledgerEntries)
      .where(and(eq(ledgerEntries.partyId, sellerId), eq(ledgerEntries.account, 'payouts_pending')));
    return splitSellerMoney(b.cash + b.bank, list, 0, -Number(pending?.n ?? 0));
  }

  async sellerMoney(sellerId: string): Promise<SellerMoney> {
    const s = await this.settings();
    const b = await this.sellerBalances(sellerId);
    const can = FinanceService.payable(b);
    const available = can.cash + can.bank;
    const open = await this.db.query.withdrawals.findFirst({
      where: and(eq(withdrawals.sellerId, sellerId), inArray(withdrawals.status, ['requested', 'ready']), eq(withdrawals.channel, 'cash')),
    });
    return {
      ...b,
      available,
      withdrawable: open ? 0 : withdrawableNow(available, s.withdrawDailyLimit, await this.takenToday(sellerId)),
      deliveryCredit: await shopCredit(this.db, sellerId),
      payoutMinimum: s.payoutMinimum,
      dailyLimit: s.withdrawDailyLimit,
      withdrawal: open ? withdrawalView(open) : null,
      cashPoint: s.cashPoint,
      lines: await this.statement(['seller_cash', 'seller_bank'], sellerId, -1),
      ...((await this.features.on('bankPayouts', sellerId)) ? { split: await this.sellerSplit(sellerId) } : {}),
    };
  }

  /** Asked for or paid since midnight in Tripoli; cancelled ones don't count. */
  async takenToday(sellerId: string, tx: Tx | Db = this.db) {
    const [r] = await tx
      .select({ n: sql<string>`coalesce(sum(coalesce(${withdrawals.paidAmount}, ${withdrawals.amount})), 0)` })
      .from(withdrawals)
      .where(and(eq(withdrawals.sellerId, sellerId), sql`${withdrawals.status} not in ('cancelled', 'rejected', 'returned')`, sql`${withdrawals.requestedAt} >= ${tripoliMidnight(new Date())}`));
    return Number(r?.n ?? 0);
  }

  /**
   * The seller asks for their balance once orders are delivered: all of it, within the
   * daily limit. The office prepares it and the seller collects it in cash.
   */
  async withdraw(sellerId: string, requestId?: string, ask?: number) {
    const s = await this.settings();
    await this.once('withdraw', requestId, () => this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'payout:' + sellerId}))`);
      const open = await tx.query.withdrawals.findFirst({
        where: and(eq(withdrawals.sellerId, sellerId), inArray(withdrawals.status, ['requested', 'ready']), eq(withdrawals.channel, 'cash')),
      });
      if (open) throw new ApiError('withdrawal_open', HttpStatus.CONFLICT);
      const can = FinanceService.payable(await this.sellerBalances(sellerId, tx));
      const available = can.cash + can.bank;
      if (available <= 0) throw new ApiError('nothing_to_withdraw', HttpStatus.UNPROCESSABLE_ENTITY);
      const allowed = withdrawableNow(available, s.withdrawDailyLimit, await this.takenToday(sellerId, tx));
      if (allowed <= 0) throw new ApiError('daily_limit_reached', HttpStatus.UNPROCESSABLE_ENTITY);
      if (ask !== undefined && ask > allowed) throw new ApiError(ask > available ? 'amount_too_high' : 'daily_limit_reached', HttpStatus.UNPROCESSABLE_ENTITY);
      const amount = ask ?? allowed;
      if (amount < s.payoutMinimum) throw new ApiError('below_payout_minimum', HttpStatus.UNPROCESSABLE_ENTITY);
      const [w] = await tx.insert(withdrawals).values({ sellerId, amount }).returning();
      await tx.insert(auditLog).values({ actorId: sellerId, action: 'money.withdraw_request', targetId: w.id, data: { amount } });
    }));
    return this.sellerMoney(sellerId);
  }

  /** The seller changes their mind before collecting. */
  async cancelWithdrawalBySeller(sellerId: string) {
    const [w] = await this.db
      .update(withdrawals)
      .set({ status: 'cancelled', cancelledAt: new Date(), cancelledBy: sellerId })
      .where(and(eq(withdrawals.sellerId, sellerId), inArray(withdrawals.status, ['requested', 'ready']), eq(withdrawals.channel, 'cash')))
      .returning();
    if (!w) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return this.sellerMoney(sellerId);
  }

  /** The office has counted the cash: the seller gets an SMS to come and collect it. */
  async withdrawalReady(actorId: string, id: string) {
    const [w] = await this.db
      .update(withdrawals)
      .set({ status: 'ready', readyAt: new Date(), readyBy: actorId })
      .where(and(eq(withdrawals.id, id), eq(withdrawals.status, 'requested'), eq(withdrawals.channel, 'cash')))
      .returning();
    if (!w) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    await this.db.insert(auditLog).values({ actorId, action: 'money.withdraw_ready', targetId: id, data: { amount: w.amount } });
    const seller = await this.db.query.users.findFirst({ where: eq(users.id, w.sellerId) });
    const s = await this.settings();
    const where = s.cashPoint.address ? ` العنوان: ${s.cashPoint.address}.` : '';
    const hours = s.cashPoint.hours ? ` الأوقات: ${s.cashPoint.hours}.` : '';
    if (seller) await this.sms.send(seller.phone, `وصّلي: مبلغك ${dinars(w.amount)} جاهز في المكتب.${where}${hours}`).catch(() => undefined);
    return withdrawalView(w);
  }

  /** The seller collected the cash at the office: the ledger moves and they get a receipt. */
  async payWithdrawal(actorId: string, id: string, requestId?: string) {
    const { w, paid, receipt } = await this.once('withdraw-pay', requestId, () => this.db.transaction(async (tx) => {
      const [w] = await tx.select().from(withdrawals).where(eq(withdrawals.id, id)).for('update');
      if (!w || w.channel !== 'cash' || (w.status !== 'requested' && w.status !== 'ready')) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'payout:' + w.sellerId}))`);
      const can = FinanceService.payable(await this.sellerBalances(w.sellerId, tx));
      // A fee since the request (a return) can make the balance smaller: never pay more than is owed.
      const paid = Math.min(w.amount, can.cash + can.bank);
      if (paid <= 0) throw new ApiError('nothing_to_withdraw', HttpStatus.UNPROCESSABLE_ENTITY);
      const txId = await this.postPayout(tx, actorId, w.sellerId, 'cash', paid, null);
      const receipt = receiptOf(txId!);
      await tx.update(ledgerEntries).set({ ref: receipt }).where(eq(ledgerEntries.txId, txId!));
      await tx.update(withdrawals).set({ status: 'paid', paidAt: new Date(), paidBy: actorId, paidAmount: paid }).where(eq(withdrawals.id, id));
      await tx.insert(auditLog).values({ actorId, action: 'money.withdraw_paid', targetId: id, data: { amount: paid, receipt } });
      return { w, paid, receipt };
    }));
    const seller = await this.db.query.users.findFirst({ where: eq(users.id, w.sellerId) });
    if (seller) await this.sms.send(seller.phone, `وصّلي: استلمت ${dinars(paid)} من المكتب. إيصال ${receipt}`).catch(() => undefined);
    return { receipt, paid };
  }

  /** The office cancels a withdrawal, with a reason the seller sees. */
  async cancelWithdrawal(actorId: string, id: string, note: string) {
    const [w] = await this.db
      .update(withdrawals)
      .set({ status: 'cancelled', cancelledAt: new Date(), cancelledBy: actorId, note })
      .where(and(eq(withdrawals.id, id), inArray(withdrawals.status, ['requested', 'ready']), eq(withdrawals.channel, 'cash')))
      .returning();
    if (!w) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    await this.db.insert(auditLog).values({ actorId, action: 'money.withdraw_cancel', targetId: id, data: { note } });
    const seller = await this.db.query.users.findFirst({ where: eq(users.id, w.sellerId) });
    if (seller) await this.sms.send(seller.phone, `وصّلي: ألغينا طلب سحب ${dinars(w.amount)}. ${note}`).catch(() => undefined);
    return withdrawalView(w);
  }

  /** Withdrawals waiting at the office, oldest first. */
  async openWithdrawals() {
    const rows = await this.db
      .select({ w: withdrawals, name: users.name, phone: users.phone, shop: sellerProfiles.shopName })
      .from(withdrawals)
      .innerJoin(users, eq(users.id, withdrawals.sellerId))
      .leftJoin(sellerProfiles, eq(sellerProfiles.userId, withdrawals.sellerId))
      .where(and(inArray(withdrawals.status, ['requested', 'ready']), eq(withdrawals.channel, 'cash')))
      .orderBy(withdrawals.requestedAt)
      .limit(200);
    return rows.map((r) => ({ ...withdrawalView(r.w), sellerId: r.w.sellerId, name: r.name, phone: r.phone, shop: r.shop }));
  }

  /** A payout made at the desk without a request (corrections, old balances). */
  async payout(actorId: string, input: z.output<typeof payoutSchema>, role?: string) {
    const seller = await this.db.query.users.findFirst({ where: and(eq(users.id, input.sellerId), eq(users.role, 'seller')) });
    if (!seller) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (input.belowMinimum && role !== 'super_admin') throw new ApiError('forbidden', HttpStatus.FORBIDDEN);
    const s = await this.settings();
    await this.once('payout', input.requestId, () => this.db.transaction(async (tx) => {
      // One payout per seller at a time: the balances are read again behind the lock, so two
      // staff paying the same seller at once can never pay more than is owed.
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'payout:' + input.sellerId}))`);
      const can = FinanceService.payable(await this.sellerBalances(input.sellerId, tx));
      if (input.amount > can.cash + can.bank) throw new ApiError('amount_too_high', HttpStatus.UNPROCESSABLE_ENTITY);
      if (can.cash + can.bank < s.payoutMinimum && !input.belowMinimum) throw new ApiError('below_payout_minimum', HttpStatus.UNPROCESSABLE_ENTITY);
      await this.postPayout(tx, actorId, input.sellerId, input.channel, input.amount, input.ref ?? null);
      await tx.insert(auditLog).values({ actorId, action: 'money.payout', targetId: input.sellerId, data: input });
    }));
    return this.sellerMoney(input.sellerId);
  }

  /** Pays `amount` out of the seller's two balances; a debt on one side is cleared into it. Inside the payout lock. */
  private async postPayout(tx: Tx, actorId: string, sellerId: string, channel: PayoutChannel, amount: number, ref: string | null) {
    const { lines } = await this.sellerOutLines(tx, sellerId, channel, amount);
    return post(tx, { kind: 'payout', actorId, ref }, [{ account: channel === 'bank' ? 'bank' : 'cash_desk', amount: -amount }, ...lines]);
  }

  /**
   * The seller's side of taking `amount` out of their two balances, the channel's own first;
   * a debt on one side is cleared into it. Inside the payout lock.
   */
  async sellerOutLines(tx: Tx, sellerId: string, channel: PayoutChannel, amount: number) {
    const balances = await this.sellerBalances(sellerId, tx);
    const own: LedgerAccount = channel === 'bank' ? 'seller_bank' : 'seller_cash';
    const other: LedgerAccount = channel === 'bank' ? 'seller_cash' : 'seller_bank';
    const ownBefore = channel === 'bank' ? balances.bank : balances.cash;
    const otherBefore = channel === 'bank' ? balances.cash : balances.bank;
    const otherAfter = otherBefore < 0 ? 0 : otherBefore - Math.max(0, amount - ownBefore);
    const ownAfter = ownBefore + otherBefore - amount - otherAfter;
    // A balance counts down in the ledger, so an entry is what was owed before less what is owed after.
    const lines: Line[] = [
      { account: own, partyId: sellerId, amount: ownBefore - ownAfter },
      { account: other, partyId: sellerId, amount: otherBefore - otherAfter },
    ];
    const fromOwn = ownBefore - ownAfter;
    const fromOther = otherBefore - otherAfter;
    return {
      lines,
      fromBank: channel === 'bank' ? fromOwn : fromOther,
      fromCash: channel === 'bank' ? fromOther : fromOwn,
    };
  }

  /* ---- Bank transfers from recipients ---- */

  async confirmTransfer(actorId: string, orderId: string, ref: string) {
    const o = await this.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
    if (!o || o.paymentMethod !== 'transfer' || !o.quote) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (o.transferConfirmedAt || o.status === 'cancelled') throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    const now = new Date();
    await this.db.transaction(async (tx) => {
      await tx.update(orders).set({ transferConfirmedAt: now, transferConfirmedBy: actorId, transferRef: ref, updatedAt: now }).where(eq(orders.id, o.id));
      await post(tx, { kind: 'transfer_received', orderId: o.id, actorId, ref }, [
        { account: 'bank', amount: o.quote!.recipientPays },
        { account: 'transfers', amount: -o.quote!.recipientPays },
      ]);
      await tx.insert(auditLog).values({ actorId, action: 'money.transfer_confirm', targetId: o.id, data: { ref } });
    });
    return { confirmedAt: now.toISOString() };
  }

  /** Gives a confirmed transfer back when the order will not be delivered. */
  async refundTransfer(actorId: string, orderId: string, ref: string) {
    const o = await this.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
    if (!o || o.paymentMethod !== 'transfer' || !o.quote) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (!o.transferConfirmedAt || o.transferRefundedAt || !['cancelled', 'returned', 'failed'].includes(o.status)) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
    const now = new Date();
    await this.db.transaction(async (tx) => {
      await tx.update(orders).set({ transferRefundedAt: now, updatedAt: now }).where(eq(orders.id, o.id));
      await post(tx, { kind: 'transfer_refund', orderId: o.id, actorId, ref }, [
        { account: 'transfers', amount: o.quote!.recipientPays },
        { account: 'bank', amount: -o.quote!.recipientPays },
      ]);
      await tx.insert(auditLog).values({ actorId, action: 'money.transfer_refund', targetId: o.id, data: { ref } });
    });
    return { refundedAt: now.toISOString() };
  }

  /** For the recipient's pages: how much to send, where, and whether it arrived. */
  async transferInfo(o: OrderRow): Promise<TransferInfo | null> {
    if (o.paymentMethod !== 'transfer' || !o.quote) return null;
    const s = await this.settings();
    return { amount: o.quote.recipientPays, confirmed: !!o.transferConfirmedAt, bank: s.bank, reference: orderCode(o.number) };
  }

  /* ---- The office ---- */

  async deposit(actorId: string, input: z.output<typeof depositSchema>) {
    await this.db.transaction(async (tx) => {
      await post(tx, { kind: 'deposit', actorId, ref: input.ref ?? null }, [
        { account: 'cash_desk', amount: -input.amount },
        { account: 'bank', amount: input.amount },
      ]);
      await tx.insert(auditLog).values({ actorId, action: 'money.deposit', data: input });
    });
    return this.overview();
  }

  /** A correction, always with a reason, set against Wasly's revenue. */
  async adjust(actorId: string, input: z.output<typeof adjustSchema>) {
    await this.db.transaction(async (tx) => {
      await post(tx, { kind: 'adjustment', actorId, note: input.note }, [
        { account: input.account, partyId: input.partyId, amount: -input.amount },
        { account: 'revenue', amount: input.amount },
      ]);
      await tx.insert(auditLog).values({ actorId, action: 'money.adjust', targetId: input.partyId, data: input });
    });
  }

  /* ---- Reading ---- */

  /** Lines of one party's accounts, newest first; `sign` turns them to the reader's side. */
  private async statement(accounts: LedgerAccount[], partyId: string, sign: 1 | -1, range?: { from: Date; to: Date }): Promise<StatementLine[]> {
    const rows = await this.db
      .select({ e: ledgerEntries, number: orders.number })
      .from(ledgerEntries)
      .leftJoin(orders, eq(orders.id, ledgerEntries.orderId))
      .where(
        and(
          eq(ledgerEntries.partyId, partyId),
          inArray(ledgerEntries.account, accounts),
          range ? sql`${ledgerEntries.createdAt} >= ${range.from} and ${ledgerEntries.createdAt} < ${range.to}` : undefined,
        ),
      )
      .orderBy(desc(ledgerEntries.createdAt), desc(ledgerEntries.id))
      .limit(range ? 5000 : STATEMENT_LINES);
    return rows.map(({ e, number }) => this.line(e, number, sign));
  }

  /** The shop's lines between two times, for its statement download. */
  sellerLinesBetween(sellerId: string, from: Date, to: Date) {
    return this.statement(['seller_cash', 'seller_bank'], sellerId, -1, { from, to });
  }

  private line(e: LedgerRow, number: number | null, sign: 1 | -1): StatementLine {
    return {
      id: e.id,
      kind: e.kind,
      orderId: e.orderId,
      orderCode: number !== null ? orderCode(number) : null,
      amount: e.amount * sign,
      ...(e.account === 'seller_cash' ? { channel: 'cash' as PayoutChannel } : e.account === 'seller_bank' ? { channel: 'bank' as PayoutChannel } : {}),
      ref: e.ref,
      note: e.note,
      at: e.createdAt.toISOString(),
    };
  }

  /** An order's entries and transfer state, for the dashboard: who got what. */
  async orderLines(orderId: string) {
    const o = await this.db.query.orders.findFirst({ where: eq(orders.id, orderId) });
    if (!o) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    const rows = await this.db.select().from(ledgerEntries).where(eq(ledgerEntries.orderId, orderId)).orderBy(ledgerEntries.createdAt);
    return {
      lines: rows.map((e) => ({ kind: e.kind, account: e.account, partyId: e.partyId, amount: e.amount, ref: e.ref, at: e.createdAt.toISOString() })),
      transfer:
        o.paymentMethod === 'transfer'
          ? { confirmedAt: o.transferConfirmedAt?.toISOString() ?? null, ref: o.transferRef, refundedAt: o.transferRefundedAt?.toISOString() ?? null }
          : null,
    };
  }

  /** Statements for the dashboard. */
  async driverStatement(driverId: string) {
    return this.driverMoney(driverId);
  }

  async sellerStatement(sellerId: string) {
    return this.sellerMoney(sellerId);
  }

  /** The finance page: what everyone holds and is owed, what is due, and whether the books balance. */
  async overview() {
    const s = await this.settings();
    const now = new Date();
    const totals = await this.db
      .select({ account: ledgerEntries.account, n: sql<string>`coalesce(sum(${ledgerEntries.amount}), 0)` })
      .from(ledgerEntries)
      .groupBy(ledgerEntries.account);
    const total = (a: LedgerAccount) => Number(totals.find((t) => t.account === a)?.n ?? 0);

    const drivers = (
      await this.db
        .select({ id: users.id, name: users.name, phone: users.phone, owed: driverProfiles.cashOwed, since: driverProfiles.cashOwedSince })
        .from(driverProfiles)
        .innerJoin(users, eq(users.id, driverProfiles.userId))
        .where(sql`${driverProfiles.cashOwed} <> 0`)
        .orderBy(desc(driverProfiles.cashOwed))
    ).map((d) => {
      const dueBy = d.owed > 0 && d.since ? new Date(d.since.getTime() + s.settlementHours * 3600_000) : null;
      return {
        id: d.id,
        name: d.name,
        phone: d.phone,
        owed: d.owed,
        dueBy: dueBy?.toISOString() ?? null,
        blocked: d.owed > s.driverCashLimit ? ('limit' as const) : dueBy && dueBy < now ? ('late' as const) : null,
      };
    });

    const sellerRows = await this.db.execute<{ id: string; name: string | null; phone: string; shop: string | null; cash: string; bank: string }>(sql`
      select u.id, u.name, u.phone, sp.shop_name as shop,
        -coalesce(sum(case when e.account = 'seller_cash' then e.amount end), 0) as cash,
        -coalesce(sum(case when e.account = 'seller_bank' then e.amount end), 0) as bank
      from ledger_entries e
      join users u on u.id = e.party_id
      left join seller_profiles sp on sp.user_id = u.id
      where e.account in ('seller_cash', 'seller_bank')
      group by u.id, u.name, u.phone, sp.shop_name
      having sum(e.amount) <> 0 or sum(case when e.account = 'seller_cash' then e.amount end) <> 0
      order by sum(e.amount)`);
    const sellers = sellerRows.rows.map((r) => {
      const b = { cash: Number(r.cash), bank: Number(r.bank) };
      const can = FinanceService.payable(b);
      return { id: r.id, name: r.name, phone: r.phone, shop: r.shop, ...b, payable: can, due: can.cash + can.bank >= s.payoutMinimum };
    });

    const transfers = await this.db
      .select({ o: orders, shop: sellerProfiles.shopName })
      .from(orders)
      .leftJoin(sellerProfiles, eq(sellerProfiles.userId, orders.sellerId))
      .where(
        and(
          eq(orders.paymentMethod, 'transfer'),
          isNotNull(orders.quote),
          isNull(orders.transferRefundedAt),
          sql`((${orders.transferConfirmedAt} is null and ${orders.status} not in ('cancelled', 'returned', 'awaiting_location'))
            or (${orders.transferConfirmedAt} is not null and ${orders.status} in ('cancelled', 'returned', 'failed')))`,
        ),
      )
      .orderBy(orders.createdAt)
      .limit(200);

    return {
      settings: s,
      withdrawals: await this.openWithdrawals(),
      accounts: {
        cashDesk: total('cash_desk'),
        bank: total('bank'),
        driversHold: total('driver'),
        owedToSellers: -(total('seller_cash') + total('seller_bank')),
        transfersHeld: -total('transfers'),
        deliveryCredit: -total('seller_credit'),
        revenue: -total('revenue'),
      },
      drivers,
      sellers,
      transfers: transfers.map(({ o, shop }) => ({
        id: o.id,
        code: orderCode(o.number),
        shop,
        recipientName: o.recipientName,
        recipientPhone: o.recipientPhone,
        amount: o.quote!.recipientPays,
        status: o.status,
        confirmedAt: o.transferConfirmedAt?.toISOString() ?? null,
        ref: o.transferRef,
        createdAt: o.createdAt.toISOString(),
        action: o.transferConfirmedAt ? ('refund' as const) : ('confirm' as const),
      })),
      checks: await this.checks(),
    };
  }

  /** The books balance: every transaction sums to zero, and drivers' totals match their entries. */
  async checks() {
    const [sum] = (await this.db.execute<{ n: string }>(sql`select coalesce(sum(amount), 0) as n from ledger_entries`)).rows;
    const unbalanced = (
      await this.db.execute<{ tx_id: string }>(sql`select tx_id from ledger_entries group by tx_id having sum(amount) <> 0 limit 20`)
    ).rows.map((r) => r.tx_id);
    const drivers = (
      await this.db.execute<{ id: string }>(sql`
        select dp.user_id as id from driver_profiles dp
        left join (select party_id, sum(amount) as n from ledger_entries where account = 'driver' group by party_id) l on l.party_id = dp.user_id
        where dp.cash_owed <> coalesce(l.n, 0) limit 20`)
    ).rows.map((r) => r.id);
    const unposted = (
      await this.db.execute<{ id: string }>(sql`
        select o.id from orders o where o.status = 'delivered' and o.quote is not null
        and o.delivered_at >= coalesce((select (value #>> '{}')::timestamptz from app_settings where key = 'ledger_start'), '-infinity')
        and not exists (select 1 from ledger_entries e where e.order_id = o.id and e.kind = 'delivery') limit 20`)
    ).rows.map((r) => r.id);
    return { total: Number(sum?.n ?? 0), unbalanced, driverMismatch: drivers, unposted, ok: Number(sum?.n ?? 0) === 0 && !unbalanced.length && !drivers.length && !unposted.length };
  }
}
