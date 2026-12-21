import { HttpStatus, Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { and, desc, eq, inArray, lt, sql } from 'drizzle-orm';
import { bankFileCsv, PayoutBatchView, payoutRef, tripoliDayStart } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { APP_CONFIG, AppConfig } from '../config';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { auditLog, ledgerEntries, payoutBatches, sellerBankAccounts, sellerProfiles, users, withdrawals } from '../db/schema';
import { FeaturesService } from '../features/features.service';
import { readFinanceSettings } from './finance-settings';
import { post, Tx } from './ledger';
import { SellerDocsService } from './seller-docs.service';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { payoutView } from './payouts.service';

const EVERY_MS = 5 * 60_000;

/** The cut-off on the Tripoli day of `now`, as a UTC instant. */
export function cutoffOn(now: Date, cutoff: string): Date {
  const [h, m] = cutoff.split(':').map(Number);
  return new Date(tripoliDayStart(now).getTime() + (h! * 60 + m!) * 60_000);
}

/**
 * The day's bank payouts. At the cut-off (12:00 Tripoli unless Settings say otherwise) the approved
 * payouts close into a batch; finance checks Wasly's bank balance, downloads the file for the bank's
 * bulk upload, and marks it sent with the bank's reference. Sending moves the money out of
 * "payouts on the way" and out of Wasly's bank account in the books.
 */
@Injectable()
export class PayoutBatchesService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(PayoutBatchesService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(KV_STORE) private readonly kv: KvStore,
    private readonly features: FeaturesService,
    private readonly docs: SellerDocsService,
    private readonly whatsapp: WhatsappService,
  ) {}

  onModuleInit() {
    if (this.config.NODE_ENV === 'test') return;
    this.timer = setInterval(() => this.autoClose().catch((e) => this.log.error(`batch close failed: ${e}`)), EVERY_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** Past today's cut-off: everything approved before it goes into a batch. */
  async autoClose(now = new Date()) {
    if ((await this.kv.incr('payout-batch:lock', 60)) > 1) return null;
    const { numbers } = await this.features.settings();
    const cut = cutoffOn(now, numbers.bankCutoff);
    if (now < cut) return null;
    return this.close(null, cut);
  }

  /** Puts the approved payouts (approved before `before`, if given) into a new batch. Null when there are none. */
  async close(actorId: string | null, before?: Date) {
    const id = await this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('payout-batch'))`);
      const ready = await tx
        .select({ id: withdrawals.id, amount: withdrawals.amount })
        .from(withdrawals)
        .where(and(eq(withdrawals.channel, 'bank'), eq(withdrawals.status, 'approved'), before ? lt(withdrawals.approvedAt, before) : undefined))
        .for('update');
      if (!ready.length) return null;
      const total = ready.reduce((n, w) => n + w.amount, 0);
      const [b] = await tx.insert(payoutBatches).values({ count: ready.length, total, closedBy: actorId }).returning();
      await tx
        .update(withdrawals)
        .set({ status: 'in_batch', batchId: b!.id })
        .where(inArray(withdrawals.id, ready.map((w) => w.id)));
      await tx.insert(auditLog).values({ actorId, action: 'money.batch_close', targetId: b!.id, data: { number: b!.number, count: ready.length, total } });
      return b!.id;
    });
    return id ? this.view(id) : null;
  }

  private async accountSum(account: 'bank' | 'cash_desk') {
    const [r] = await this.db.select({ n: sql<string>`coalesce(sum(${ledgerEntries.amount}), 0)` }).from(ledgerEntries).where(eq(ledgerEntries.account, account));
    return Number(r?.n ?? 0);
  }

  private async rows(batchId: string) {
    return this.db
      .select({ w: withdrawals, shop: sellerProfiles.shopName, holder: sellerBankAccounts.holderName, iban: sellerBankAccounts.iban })
      .from(withdrawals)
      .leftJoin(sellerProfiles, eq(sellerProfiles.userId, withdrawals.sellerId))
      .leftJoin(sellerBankAccounts, eq(sellerBankAccounts.id, withdrawals.bankAccountId))
      .where(eq(withdrawals.batchId, batchId))
      .orderBy(withdrawals.requestedAt);
  }

  async view(id: string): Promise<PayoutBatchView> {
    const b = await this.db.query.payoutBatches.findFirst({ where: eq(payoutBatches.id, id) });
    if (!b) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    const [bankBalance, deskCash, rows] = await Promise.all([this.accountSum('bank'), this.accountSum('cash_desk'), this.rows(id)]);
    return {
      id: b.id,
      number: b.number,
      status: b.status,
      count: b.count,
      total: b.total,
      closedAt: b.closedAt.toISOString(),
      sentAt: b.sentAt?.toISOString() ?? null,
      bankRef: b.bankRef,
      note: b.note,
      bankBalance,
      deskCash,
      depositFirst: b.status === 'closed' ? Math.max(0, b.total - bankBalance) : 0,
      payouts: rows.map((r) => ({
        ...payoutView(r.w, r.iban),
        sellerId: r.w.sellerId,
        shop: r.shop,
        holderName: r.holder,
        iban: r.iban,
        reference: payoutRef(r.w.id),
      })),
    };
  }

  async list(limit = 30) {
    return this.db.query.payoutBatches.findMany({ orderBy: desc(payoutBatches.number), limit });
  }

  /** The file for the bank's bulk upload, in the columns set in Settings. */
  async file(id: string) {
    const b = await this.view(id);
    const { bankFile } = await readFinanceSettings(this.db);
    const date = new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);
    const csv = bankFileCsv(
      b.payouts.map((p) => ({ iban: p.iban ?? '', name: p.holderName ?? p.shop ?? '', amount: p.amount, reference: p.reference })),
      bankFile.columns,
      date,
    );
    return { name: `wasly-batch-${b.number}-${date}.csv`, csv, total: b.total, count: b.count };
  }

  /** Finance uploaded the file at the bank: the payouts are on their way and the books move. */
  async markSent(actorId: string, id: string, bankRef: string, note?: string) {
    const paid = await this.db.transaction(async (tx: Tx) => {
      const [b] = await tx.select().from(payoutBatches).where(eq(payoutBatches.id, id)).for('update');
      if (!b) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
      if (b.status !== 'closed') throw new ApiError('wrong_step', HttpStatus.CONFLICT);
      const list = await tx.select().from(withdrawals).where(and(eq(withdrawals.batchId, id), eq(withdrawals.status, 'in_batch')));
      const total = list.reduce((n, w) => n + w.amount, 0);
      const now = new Date();
      await post(tx, { kind: 'payout_sent', actorId, ref: bankRef, note: `batch ${b.number}` }, [
        ...list.map((w) => ({ account: 'payouts_pending' as const, partyId: w.sellerId, amount: w.amount })),
        { account: 'bank', amount: -total },
      ]);
      if (list.length) await tx.update(withdrawals).set({ status: 'sent', sentAt: now }).where(inArray(withdrawals.id, list.map((w) => w.id)));
      await tx.update(payoutBatches).set({ status: 'sent', sentAt: now, sentBy: actorId, bankRef, note: note ?? null, total, count: list.length }).where(eq(payoutBatches.id, id));
      await tx.insert(auditLog).values({ actorId, action: 'money.batch_sent', targetId: id, data: { number: b.number, total, bankRef } });
      return list;
    });
    void this.tellShops(paid).catch((e) => this.log.warn(`payout messages failed: ${(e as Error).message}`));
    return this.view(id);
  }

  /** The amount and the expected day, on WhatsApp only: the app shows the same. */
  private async tellShops(list: (typeof withdrawals.$inferSelect)[]) {
    for (const w of list) {
      const shop = await this.db.query.users.findFirst({ where: eq(users.id, w.sellerId), columns: { phone: true } });
      if (!shop || !(await this.whatsapp.canSend({ template: 'payoutSent', phone: shop.phone, sellerId: w.sellerId }))) continue;
      const link = await this.docs.receiptToken(w.sellerId, w.id);
      await this.whatsapp.send({ template: 'payoutSent', phone: shop.phone, sellerId: w.sellerId, params: [String(w.amount / 1000)], link, text: null });
    }
  }
}
