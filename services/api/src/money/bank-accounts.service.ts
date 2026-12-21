import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { BankAccountStatus, BankAccountView, checkLibyanIban, maskIban } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { DB, Db } from '../db/database';
import { auditLog, sellerBankAccounts, users } from '../db/schema';
import { FeaturesService } from '../features/features.service';
import { OtpService } from '../auth/otp.service';
import { SignInService } from '../auth/sign-in.service';
import { PushService } from '../push/push.service';
import { SMS_SENDER, SmsSender } from '../sms/sms-sender';
import { readFinanceSettings } from './finance-settings';

type Row = typeof sellerBankAccounts.$inferSelect;

/**
 * Shops' bank accounts for payouts. Every change, by the shop or the office, waits out the hold,
 * is texted and pushed to the shop, and goes in the audit log. The shop's own change needs its
 * password and a code sent by text. The office matches the holder's name before money goes there.
 */
@Injectable()
export class BankAccountsService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(SMS_SENDER) private readonly sms: SmsSender,
    private readonly features: FeaturesService,
    private readonly otp: OtpService,
    private readonly signIn: SignInService,
    private readonly push: PushService,
  ) {}

  async view(r: Row, now = new Date()): Promise<BankAccountView> {
    const { banks } = await readFinanceSettings(this.db);
    const bankCode = r.iban.slice(4, 7);
    return {
      id: r.id,
      iban: r.iban,
      bankCode,
      bankName: banks.find((b) => b.code === bankCode)?.name ?? null,
      holderName: r.holderName,
      status: r.status,
      holdUntil: r.holdUntil.toISOString(),
      usable: !r.replacedAt && r.status === 'verified' && r.holdUntil <= now,
      note: r.note,
      createdAt: r.createdAt.toISOString(),
      replacedAt: r.replacedAt?.toISOString() ?? null,
    };
  }

  current(sellerId: string) {
    return this.db.query.sellerBankAccounts.findFirst({
      where: and(eq(sellerBankAccounts.sellerId, sellerId), isNull(sellerBankAccounts.replacedAt)),
    });
  }

  /** The current account, if money can go to it now. */
  async usable(sellerId: string, now = new Date()): Promise<Row | null> {
    const r = await this.current(sellerId);
    return r && r.status === 'verified' && r.holdUntil <= now ? r : null;
  }

  async mine(sellerId: string): Promise<BankAccountView | null> {
    const r = await this.current(sellerId);
    return r ? this.view(r) : null;
  }

  async history(sellerId: string): Promise<BankAccountView[]> {
    const rows = await this.db.query.sellerBankAccounts.findMany({
      where: eq(sellerBankAccounts.sellerId, sellerId),
      orderBy: desc(sellerBankAccounts.createdAt),
      limit: 20,
    });
    return Promise.all(rows.map((r) => this.view(r)));
  }

  private async ensureOn(sellerId: string) {
    if (!(await this.features.on('bankPayouts', sellerId))) throw new ApiError('feature_off', HttpStatus.FORBIDDEN);
  }

  /** Step one of the shop's change: a code by text to its own phone. */
  async requestCode(sellerId: string) {
    await this.ensureOn(sellerId);
    const user = await this.db.query.users.findFirst({ where: eq(users.id, sellerId) });
    if (!user) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return this.otp.request(user.phone);
  }

  /** Step two: the new account, with the password and the code. */
  async setBySeller(sellerId: string, input: { iban: string; holderName: string; password: string; code: string }, ip = '') {
    await this.ensureOn(sellerId);
    const user = await this.db.query.users.findFirst({ where: eq(users.id, sellerId) });
    if (!user) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    await this.signIn.checkPassword(user.phone, input.password, ip);
    await this.otp.verify(user.phone, input.code);
    return this.save(sellerId, sellerId, input, 'money.bank_account_set');
  }

  /** The office sets it for the shop (in person, with papers): the same hold and alerts, and the audit log. */
  async setByOffice(actorId: string, sellerId: string, input: { iban: string; holderName: string }) {
    const seller = await this.db.query.users.findFirst({ where: eq(users.id, sellerId) });
    if (!seller || seller.role !== 'seller') throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return this.save(actorId, sellerId, input, 'money.bank_account_set_by_office');
  }

  private async save(actorId: string, sellerId: string, input: { iban: string; holderName: string }, action: string) {
    const check = checkLibyanIban(input.iban);
    if (!check.ok) throw new ApiError('wrong_iban', HttpStatus.UNPROCESSABLE_ENTITY, { reason: check.reason });
    const { numbers } = await this.features.settings();
    const now = new Date();
    const row = await this.db.transaction(async (tx) => {
      const old = await tx.query.sellerBankAccounts.findFirst({
        where: and(eq(sellerBankAccounts.sellerId, sellerId), isNull(sellerBankAccounts.replacedAt)),
      });
      if (old) await tx.update(sellerBankAccounts).set({ replacedAt: now }).where(eq(sellerBankAccounts.id, old.id));
      const [r] = await tx
        .insert(sellerBankAccounts)
        .values({
          sellerId,
          iban: check.iban,
          holderName: input.holderName.trim(),
          holdUntil: new Date(now.getTime() + numbers.accountHoldHours * 3600_000),
          createdBy: actorId,
          createdAt: now,
        })
        .returning();
      // Only the last four digits go in the log.
      await tx.insert(auditLog).values({
        actorId,
        action,
        targetId: sellerId,
        data: { account: maskIban(check.iban), replaced: old ? maskIban(old.iban) : null },
      });
      return r!;
    });
    const last4 = check.iban.slice(-4);
    const seller = await this.db.query.users.findFirst({ where: eq(users.id, sellerId) });
    if (seller) {
      await this.sms
        .send(seller.phone, `وصّلي: تغيّر حسابك البنكي للسحب إلى حساب ينتهي بـ ${last4}. إن لم تكن أنت اتصل بنا فورًا.`)
        .catch(() => undefined);
    }
    this.push.bankAccountChanged(sellerId, last4);
    return this.view(row);
  }

  /** Finance matches the holder's name to the shop, or stops payouts to it. */
  async review(actorId: string, id: string, status: Exclude<BankAccountStatus, 'name_check'>, note?: string) {
    const [r] = await this.db
      .update(sellerBankAccounts)
      .set({ status, note: note ?? null, reviewedAt: new Date(), reviewedBy: actorId })
      .where(and(eq(sellerBankAccounts.id, id), isNull(sellerBankAccounts.replacedAt)))
      .returning();
    if (!r) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    await this.db.insert(auditLog).values({ actorId, action: 'money.bank_account_review', targetId: r.sellerId, data: { account: maskIban(r.iban), status, note: note ?? null } });
    return this.view(r);
  }

  /** Payouts stop until finance looks again (a returned transfer). */
  async flag(tx: Parameters<Parameters<Db['transaction']>[0]>[0], sellerId: string, note: string) {
    await tx
      .update(sellerBankAccounts)
      .set({ status: 'on_hold', note })
      .where(and(eq(sellerBankAccounts.sellerId, sellerId), isNull(sellerBankAccounts.replacedAt)));
  }
}
