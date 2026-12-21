import { HttpStatus, Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { and, desc, eq, gte, inArray, isNotNull, notInArray, sql } from 'drizzle-orm';
import { AutoPayout, BANK_PAYOUT_OPEN, DEFAULT_AUTO_PAYOUT, formatLyd, maskIban, PayoutFlag, Role, tripoliDayStart, WithdrawalStatus, WithdrawalView, withdrawableNow } from '@wasly/shared';
import { APP_CONFIG, AppConfig } from '../config';
import { KV_STORE, KvStore } from '../common/kv-store';
import { ApiError } from '../common/api-error';
import { DB, Db } from '../db/database';
import { auditLog, sellerBankAccounts, sellerProfiles, users, withdrawals } from '../db/schema';
import { FeaturesService } from '../features/features.service';
import { SMS_SENDER, SmsSender } from '../sms/sms-sender';
import { BankAccountsService } from './bank-accounts.service';
import { FinanceService } from './finance.service';
import { post, Tx } from './ledger';

type Row = typeof withdrawals.$inferSelect;
const dinars = (d: number) => `${formatLyd(d)} د.ل`;

/** Sunday 00:00 in Tripoli of the week holding `now`, and the Tripoli weekday (0 = Sunday). */
export function tripoliWeek(now: Date) {
  const day = tripoliDayStart(now);
  const weekday = new Date(day.getTime() + 2 * 3600_000 + 12 * 3600_000).getUTCDay();
  return { start: new Date(day.getTime() - weekday * 86400_000), weekday, day };
}

export function payoutView(w: Row, iban?: string | null, secondAbove = Infinity): WithdrawalView {
  return {
    id: w.id,
    amount: w.paidAmount ?? w.amount,
    status: w.status,
    requestedAt: w.requestedAt.toISOString(),
    readyAt: w.readyAt?.toISOString() ?? null,
    paidAt: w.paidAt?.toISOString() ?? null,
    cancelledAt: w.cancelledAt?.toISOString() ?? null,
    note: w.note,
    channel: w.channel,
    fee: w.fee,
    account: iban ? iban.slice(-4) : null,
    preparedAt: w.preparedAt?.toISOString() ?? null,
    approvedAt: w.approvedAt?.toISOString() ?? null,
    sentAt: w.sentAt?.toISOString() ?? null,
    needsSecond: w.status === 'requested' && w.amount > secondAbove && !w.superApprovedBy,
    flags: w.flags,
  };
}

/**
 * Payouts to shops' bank accounts. At the request the money leaves the shop's balance and waits in
 * "payouts on the way"; a rejection puts it back the same way. One person prepares, another
 * approves, and big amounts need the super admin as well. Batches and the bank file come next.
 */
@Injectable()
export class PayoutsService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(PayoutsService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(KV_STORE) private readonly kv: KvStore,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    private readonly finance: FinanceService,
    private readonly accounts: BankAccountsService,
    private readonly features: FeaturesService,
  ) {}

  /** What a bank payout asked for now could be: the split's available part, less a cash withdrawal still open. */
  async bankAvailable(sellerId: string, tx: Tx | Db = this.db) {
    const split = await this.finance.sellerSplit(sellerId, tx);
    const cash = await tx.query.withdrawals.findFirst({
      where: and(eq(withdrawals.sellerId, sellerId), eq(withdrawals.channel, 'cash'), inArray(withdrawals.status, ['requested', 'ready'])),
    });
    return Math.max(0, split.available - (cash?.amount ?? 0));
  }

  onModuleInit() {
    if (this.config.NODE_ENV === 'test') return;
    this.timer = setInterval(() => this.autoRun().catch((e) => this.log.error(`weekly payouts failed: ${e}`)), 30 * 60_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Bank transfers asked for this week (Sunday to Saturday, Tripoli), not counting rejected or returned ones. */
  private async usedThisWeek(sellerId: string, tx: Tx | Db, now = new Date()) {
    const [r] = await tx
      .select({ n: sql<string>`count(*)` })
      .from(withdrawals)
      .where(
        and(
          eq(withdrawals.sellerId, sellerId),
          eq(withdrawals.channel, 'bank'),
          notInArray(withdrawals.status, ['rejected', 'returned']),
          gte(withdrawals.requestedAt, tripoliWeek(now).start),
        ),
      );
    return Number(r?.n ?? 0);
  }

  /** The fee for one more transfer this week: the weekly free ones come first. */
  async feeFor(sellerId: string, tx: Tx | Db = this.db, now = new Date()): Promise<number> {
    const { numbers } = await this.features.settings();
    return (await this.usedThisWeek(sellerId, tx, now)) >= numbers.freeTransfersPerWeek ? numbers.extraTransferFee : 0;
  }

  /**
   * Why a person must look first: a new shop's first payout within its first days, or an amount far
   * above what the shop usually takes out (the average of its last five).
   */
  private async flagsFor(tx: Tx, sellerId: string, amount: number): Promise<PayoutFlag[]> {
    const { numbers } = await this.features.settings();
    const flags: PayoutFlag[] = [];
    const seller = await tx.query.users.findFirst({ where: eq(users.id, sellerId) });
    const past = await tx
      .select({ amount: sql<number>`coalesce(${withdrawals.paidAmount}, ${withdrawals.amount})` })
      .from(withdrawals)
      .where(and(eq(withdrawals.sellerId, sellerId), inArray(withdrawals.status, ['paid', 'sent', 'in_batch', 'approved'])))
      .orderBy(desc(withdrawals.requestedAt))
      .limit(5);
    if (seller && !past.length && Date.now() - seller.createdAt.getTime() < numbers.newShopReviewDays * 86400_000) flags.push('new_shop');
    if (past.length) {
      const usual = past.reduce((n, p) => n + Number(p.amount), 0) / past.length;
      if (amount > usual * numbers.unusualPayoutFactor) flags.push('unusual_amount');
    }
    return flags;
  }

  /* ---- Weekly payouts ---- */

  async auto(sellerId: string): Promise<AutoPayout> {
    const p = await this.db.query.sellerProfiles.findFirst({ where: eq(sellerProfiles.userId, sellerId) });
    return p?.autoPayout ?? DEFAULT_AUTO_PAYOUT;
  }

  async setAuto(sellerId: string, value: AutoPayout) {
    if (!(await this.features.on('autoPayouts', sellerId)) || !(await this.features.on('bankPayouts', sellerId))) throw new ApiError('feature_off', HttpStatus.FORBIDDEN);
    await this.db.update(sellerProfiles).set({ autoPayout: value }).where(eq(sellerProfiles.userId, sellerId));
    await this.db.insert(auditLog).values({ actorId: sellerId, action: 'money.auto_payout', targetId: sellerId, data: value });
    return value;
  }

  /**
   * From 08:00 Tripoli on each shop's chosen day, one request for everything available above what it
   * keeps; it goes through every check a request by hand does, and lands in that day's batch.
   */
  async autoRun(now = new Date()) {
    const { weekday, day } = tripoliWeek(now);
    if (now.getTime() < day.getTime() + 8 * 3600_000) return 0;
    if ((await this.kv.incr('auto-payouts:lock', 120)) > 1) return 0;
    const shops = await this.db.select({ id: sellerProfiles.userId, auto: sellerProfiles.autoPayout }).from(sellerProfiles).where(isNotNull(sellerProfiles.autoPayout));
    let made = 0;
    for (const s of shops) {
      if (!s.auto?.on || s.auto.day !== weekday) continue;
      if (!(await this.features.on('autoPayouts', s.id))) continue;
      const done = await this.db.query.withdrawals.findFirst({
        where: and(eq(withdrawals.sellerId, s.id), eq(withdrawals.auto, true), gte(withdrawals.requestedAt, day)),
      });
      if (done) continue;
      try {
        const amount = (await this.bankAvailable(s.id)) - (await this.feeFor(s.id, this.db, now)) - s.auto.keep;
        if (amount <= 0) continue;
        await this.request(s.id, amount, undefined, { auto: true });
        made++;
      } catch (e) {
        // A check said no (the minimum, the account's hold): next week, or by hand.
        this.log.warn(`weekly payout for ${s.id} skipped: ${(e as ApiError).code ?? e}`);
      }
    }
    return made;
  }

  /** The shop asks for an amount, or all of it, to its bank account. */
  async request(sellerId: string, ask: number | undefined, requestId?: string, opts: { auto?: boolean } = {}) {
    if (!(await this.features.on('bankPayouts', sellerId))) throw new ApiError('feature_off', HttpStatus.FORBIDDEN);
    const account = await this.accounts.current(sellerId);
    if (!account || account.status === 'rejected') throw new ApiError('bank_account_needed', HttpStatus.UNPROCESSABLE_ENTITY);
    if (account.status !== 'verified' || account.holdUntil > new Date()) throw new ApiError('account_on_hold', HttpStatus.UNPROCESSABLE_ENTITY);
    const s = await this.finance.settings();
    const { numbers } = await this.features.settings();
    const w = await this.finance.once('bank-payout', requestId, () =>
      this.db.transaction(async (tx) => {
        // Behind the shop's payout lock the balance is read again: two requests at once can't spend the same money.
        await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${'payout:' + sellerId}))`);
        const available = await this.bankAvailable(sellerId, tx);
        const fee = await this.feeFor(sellerId, tx);
        const amount = ask ?? available - fee;
        if (amount <= 0 || available <= 0) throw new ApiError('nothing_to_withdraw', HttpStatus.UNPROCESSABLE_ENTITY);
        if (amount + fee > available) throw new ApiError('amount_too_high', HttpStatus.UNPROCESSABLE_ENTITY);
        if (amount < s.payoutMinimum) throw new ApiError('below_payout_minimum', HttpStatus.UNPROCESSABLE_ENTITY);
        if (withdrawableNow(amount, s.withdrawDailyLimit, await this.finance.takenToday(sellerId, tx)) < amount) {
          throw new ApiError('daily_limit_reached', HttpStatus.UNPROCESSABLE_ENTITY);
        }
        const out = await this.finance.sellerOutLines(tx, sellerId, 'bank', amount);
        await post(tx, { kind: 'payout_requested', actorId: sellerId }, [...out.lines, { account: 'payouts_pending', partyId: sellerId, amount: -amount }]);
        let fromCash = out.fromCash;
        let fromBank = out.fromBank;
        if (fee > 0) {
          const f = await this.finance.sellerOutLines(tx, sellerId, 'bank', fee);
          await post(tx, { kind: 'payout_fee', actorId: sellerId }, [...f.lines, { account: 'revenue', amount: -fee }]);
          fromCash += f.fromCash;
          fromBank += f.fromBank;
        }
        const flags = await this.flagsFor(tx, sellerId, amount);
        // Small amounts to a verified account approve themselves, when nothing needs a look.
        const autoOk = numbers.autoApproveSmall && amount < numbers.autoApproveBelow && flags.length === 0;
        const now = new Date();
        const [row] = await tx
          .insert(withdrawals)
          .values({
            sellerId,
            amount,
            fee,
            channel: 'bank',
            bankAccountId: account.id,
            fromCash,
            fromBank,
            flags,
            auto: opts.auto ?? false,
            status: autoOk ? 'approved' : 'requested',
            approvedAt: autoOk ? now : null,
            requestedAt: now,
          })
          .returning();
        await tx.insert(auditLog).values({ actorId: sellerId, action: 'money.bank_payout_request', targetId: row!.id, data: { amount, fee, account: maskIban(account.iban), auto: opts.auto ?? false, approved: autoOk } });
        return row!;
      }),
    );
    return payoutView(w, account.iban, numbers.secondApprovalAbove);
  }

  private async load(tx: Tx, id: string) {
    const [w] = await tx.select().from(withdrawals).where(eq(withdrawals.id, id)).for('update');
    if (!w || w.channel !== 'bank') throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return w;
  }

  /** Finance checks the request (the account, the orders behind it) and marks it ready for someone else to approve. */
  async prepare(actorId: string, id: string) {
    const w = await this.db.transaction(async (tx) => {
      const w = await this.load(tx, id);
      if (w.status !== 'requested' || w.preparedBy) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
      const [u] = await tx.update(withdrawals).set({ preparedAt: new Date(), preparedBy: actorId }).where(eq(withdrawals.id, id)).returning();
      await tx.insert(auditLog).values({ actorId, action: 'money.bank_payout_prepare', targetId: id, data: { amount: w.amount } });
      return u!;
    });
    return this.view(w);
  }

  /**
   * Another person approves. Above the second-approval amount both a staff member and the super admin
   * approve, each once, neither of them the preparer.
   */
  async approve(actorId: string, role: Role, id: string) {
    const { numbers } = await this.features.settings();
    const w = await this.db.transaction(async (tx) => {
      const w = await this.load(tx, id);
      if (w.status !== 'requested' || !w.preparedBy) throw new ApiError('wrong_step', HttpStatus.CONFLICT);
      if (w.preparedBy === actorId) throw new ApiError('self_approval', HttpStatus.FORBIDDEN);
      if (w.approvedBy === actorId || w.superApprovedBy === actorId) throw new ApiError('self_approval', HttpStatus.FORBIDDEN);
      const big = w.amount > numbers.secondApprovalAbove;
      const now = new Date();
      const set: Partial<Row> = {};
      if (big && role === 'super_admin' && !w.superApprovedBy) Object.assign(set, { superApprovedBy: actorId, superApprovedAt: now });
      else if (!w.approvedBy) Object.assign(set, { approvedBy: actorId, approvedAt: now });
      else throw new ApiError('second_approval_needed', HttpStatus.FORBIDDEN);
      const after = { ...w, ...set };
      if (after.approvedBy && (!big || after.superApprovedBy)) set.status = 'approved';
      const [u] = await tx.update(withdrawals).set(set).where(eq(withdrawals.id, id)).returning();
      await tx.insert(auditLog).values({ actorId, action: 'money.bank_payout_approve', targetId: id, data: { amount: w.amount, second: !!set.superApprovedBy, done: set.status === 'approved' } });
      return u!;
    });
    return this.view(w);
  }

  /** Stopped before it is sent: the money goes back to the shop's balance, fee included. */
  async reject(actorId: string, id: string, note: string) {
    const w = await this.db.transaction(async (tx) => {
      const w = await this.load(tx, id);
      if (w.status !== 'requested' && w.status !== 'approved') throw new ApiError('wrong_step', HttpStatus.CONFLICT);
      await this.putBack(tx, w, actorId, 'payouts_pending', note);
      const [u] = await tx.update(withdrawals).set({ status: 'rejected', cancelledAt: new Date(), cancelledBy: actorId, note }).where(eq(withdrawals.id, id)).returning();
      await tx.insert(auditLog).values({ actorId, action: 'money.bank_payout_reject', targetId: id, data: { amount: w.amount, note } });
      return u!;
    });
    const seller = await this.db.query.users.findFirst({ where: eq(users.id, w.sellerId) });
    if (seller) await this.sms.send(seller.phone, `وصّلي: أوقفنا تحويل ${dinars(w.amount)} إلى حسابك، ورجع المبلغ إلى رصيدك. ${note}`).catch(() => undefined);
    return this.view(w);
  }

  /** The money back into the shop's two balances, as it came out. `from`: where it sat (on the way, or the bank after a return). */
  async putBack(tx: Tx, w: Row, actorId: string, from: 'payouts_pending' | 'bank', note: string | null) {
    await post(tx, { kind: 'payout_returned', actorId, note }, [
      from === 'payouts_pending' ? { account: 'payouts_pending', partyId: w.sellerId, amount: w.amount } : { account: 'bank', amount: w.amount },
      { account: 'revenue', amount: w.fee },
      { account: 'seller_cash', partyId: w.sellerId, amount: -w.fromCash },
      { account: 'seller_bank', partyId: w.sellerId, amount: -w.fromBank },
    ]);
  }

  async view(w: Row): Promise<WithdrawalView> {
    const { numbers } = await this.features.settings();
    const acc = w.bankAccountId ? await this.db.query.sellerBankAccounts.findFirst({ where: eq(sellerBankAccounts.id, w.bankAccountId) }) : null;
    return payoutView(w, acc?.iban, numbers.secondApprovalAbove);
  }

  /** The bank part of the shop's money screen. */
  async summary(sellerId: string) {
    const available = await this.bankAvailable(sellerId);
    const fee = await this.feeFor(sellerId);
    const { numbers } = await this.features.settings();
    return {
      available: Math.max(0, available - fee),
      fee,
      account: await this.accounts.mine(sellerId),
      payouts: await this.mine(sellerId),
      freeLeft: Math.max(0, numbers.freeTransfersPerWeek - (await this.usedThisWeek(sellerId, this.db))),
      ...((await this.features.on('autoPayouts', sellerId)) ? { auto: await this.auto(sellerId) } : {}),
    };
  }

  /** The shop's recent bank payouts, newest first. */
  async mine(sellerId: string, limit = 10) {
    const rows = await this.db.query.withdrawals.findMany({
      where: and(eq(withdrawals.sellerId, sellerId), eq(withdrawals.channel, 'bank')),
      orderBy: desc(withdrawals.requestedAt),
      limit,
    });
    return Promise.all(rows.map((w) => this.view(w)));
  }

  /** The office's queue: bank payouts by status, oldest first. */
  async queue(statuses: WithdrawalStatus[] = BANK_PAYOUT_OPEN) {
    const { numbers } = await this.features.settings();
    const rows = await this.db
      .select({ w: withdrawals, name: users.name, phone: users.phone, shop: sellerProfiles.shopName, iban: sellerBankAccounts.iban, holder: sellerBankAccounts.holderName })
      .from(withdrawals)
      .innerJoin(users, eq(users.id, withdrawals.sellerId))
      .leftJoin(sellerProfiles, eq(sellerProfiles.userId, withdrawals.sellerId))
      .leftJoin(sellerBankAccounts, eq(sellerBankAccounts.id, withdrawals.bankAccountId))
      .where(and(eq(withdrawals.channel, 'bank'), inArray(withdrawals.status, statuses)))
      .orderBy(withdrawals.requestedAt)
      .limit(300);
    return rows.map((r) => ({
      ...payoutView(r.w, r.iban, numbers.secondApprovalAbove),
      sellerId: r.w.sellerId,
      name: r.name,
      phone: r.phone,
      shop: r.shop,
      holderName: r.holder,
      preparedBy: r.w.preparedBy,
      approvedBy: r.w.approvedBy,
    }));
  }
}
