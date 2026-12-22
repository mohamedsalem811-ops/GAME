import { HttpStatus, Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { DEFAULT_PRIVACY_SETTINGS, PrivacySettings, privacySettingsSchema } from '@wasly/shared';
import { APP_CONFIG, AppConfig } from '../config';
import { shopCredit } from '../money/invites';
import { post } from '../money/ledger';
import { ApiError } from '../common/api-error';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, driverContracts, driverProfiles, messages, orders, photos, pickupAddresses, pushTokens, refreshTokens, shareCards, deviceKeys, passkeys, sellerProfiles, supportMessages, users } from '../db/schema';
import { FILE_STORE, FileStore } from '../photos/file-store';
import { WhatsappService } from '../whatsapp/whatsapp.service';
import { SupportService } from '../support/support.service';

export const PRIVACY_KEY = 'privacy';
const OPEN_ORDER = ['awaiting_location', 'pending', 'assigned', 'picked_up', 'failed'];
/** Proof photos of a driver's papers: erased with the account. The signed contract stays (a legal record). */
const DRIVER_PAPERS = ['id_card', 'licence', 'vehicle', 'vehicle_papers', 'driver_face'] as const;

/**
 * What the privacy policy promises, done by the system:
 * - chats, voice notes and photos are erased a set time after the order ends;
 * - a person can ask, from the app, for their account to be deleted, and the office erases it.
 */
@Injectable()
export class PrivacyService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(PrivacyService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(FILE_STORE) private readonly files: FileStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly support: SupportService,
    private readonly whatsapp: WhatsappService,
  ) {}

  onModuleInit() {
    if (this.config.NODE_ENV === 'test') return;
    // Daily, and once shortly after start.
    setTimeout(() => this.sweep().catch((e) => this.log.error(`privacy sweep failed: ${e}`)), 60_000).unref();
    this.timer = setInterval(() => this.sweep().catch((e) => this.log.error(`privacy sweep failed: ${e}`)), 24 * 3600_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /* ---- Settings, changed by the super admin ---- */

  async settings(): Promise<PrivacySettings> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, PRIVACY_KEY) });
    const parsed = privacySettingsSchema.safeParse({ ...DEFAULT_PRIVACY_SETTINGS, ...((row?.value as object) ?? {}) });
    return parsed.success ? parsed.data : DEFAULT_PRIVACY_SETTINGS;
  }

  async updateSettings(actorId: string, value: PrivacySettings): Promise<PrivacySettings> {
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: PRIVACY_KEY, value, updatedBy: actorId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actorId, updatedAt: new Date() } });
      await tx.insert(auditLog).values({ actorId, action: 'settings.privacy', data: value });
    });
    return value;
  }

  /* ---- Keeping data only as long as needed ---- */

  /**
   * Erases chats, voice notes and order photos of orders that ended long enough ago.
   * An order with a support ticket still open keeps everything until the ticket is resolved.
   */
  async sweep(now = new Date()): Promise<{ messages: number; photos: number; recipients: number }> {
    const s = await this.settings();
    const ended = (days: number) => sql`
      select o.id from orders o
      where o.status in ('delivered', 'returned', 'cancelled')
        and coalesce(o.delivered_at, o.returned_at, o.cancelled_at, o.updated_at) < ${new Date(now.getTime() - days * 86_400_000)}
        and not exists (select 1 from support_tickets t where t.order_id = o.id and t.status <> 'resolved')
        -- The driver's unpaid cash is being collected: its orders are the evidence.
        and not exists (select 1 from collection_cases cc where cc.driver_id = o.driver_id and cc.status <> 'settled')`;

    // Chats first: they point at photos.
    const gone = await this.db.delete(messages).where(sql`${messages.orderId} in (${ended(s.chatDays)})`).returning({ voiceKey: messages.voiceKey, photoId: messages.photoId });
    for (const m of gone) if (m.voiceKey) await this.files.remove(m.voiceKey).catch(() => undefined);
    // The shop's voice notes for the driver go with the chats.
    const notes = await this.db
      .select({ id: orders.id, key: orders.noteVoiceKey })
      .from(orders)
      .where(sql`${orders.id} in (${ended(s.chatDays)}) and ${orders.noteVoiceKey} is not null`);
    if (notes.length) {
      await this.db.update(orders).set({ noteVoiceKey: null, noteVoiceSeconds: null }).where(inArray(orders.id, notes.map((n) => n.id)));
      for (const n of notes) if (n.key) await this.files.remove(n.key).catch(() => undefined);
    }
    const chatPhotos = gone.map((m) => m.photoId).filter((id): id is string => !!id);

    // Order photos, and the chat photos just freed, unless a support message still shows them.
    const stillShown = sql`not exists (select 1 from support_messages sm where sm.photo_id = ${photos.id})
      and not exists (select 1 from messages m where m.photo_id = ${photos.id})
      and not exists (select 1 from driver_contracts c where c.signature_photo_id = ${photos.id})`;
    const old = await this.db
      .delete(photos)
      .where(
        and(
          stillShown,
          chatPhotos.length
            ? sql`(${photos.orderId} in (${ended(s.mediaDays)}) or ${inArray(photos.id, chatPhotos)})`
            : sql`${photos.orderId} in (${ended(s.mediaDays)})`,
        ),
      )
      .returning({ key: photos.storageKey });
    for (const p of old) await this.files.remove(p.key).catch(() => undefined);

    // The recipient has no account to delete, so their details on old orders go on a timer.
    const people = await this.db
      .update(orders)
      .set({ recipientName: '—', recipientPhone: 'erased', dropLat: null, dropLng: null, dropLandmark: null, dropArea: null, dropDetails: null, ratingComment: null })
      .where(sql`${orders.id} in (${ended(s.recipientDays)}) and ${orders.recipientPhone} <> 'erased'`)
      .returning({ id: orders.id });

    await this.whatsapp.eraseOlderThan(s.recipientDays);

    if (gone.length || old.length || people.length) this.log.log(`privacy sweep: ${gone.length} messages, ${old.length} photos, ${people.length} recipients erased`);
    return { messages: gone.length, photos: old.length, recipients: people.length };
  }

  /* ---- Deleting an account ---- */

  /** From the app: recorded, and a support ticket tells the office. The person stays signed in to settle any money. */
  async requestDeletion(userId: string, role: 'seller' | 'driver', reason?: string): Promise<{ requestedAt: string }> {
    const [before] = await this.db.select({ at: users.deletionRequestedAt }).from(users).where(eq(users.id, userId));
    if (!before) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (before.at) return { requestedAt: before.at.toISOString() };
    const at = new Date();
    // Once per request, however many times the button is pressed.
    const [won] = await this.db
      .update(users)
      .set({ deletionRequestedAt: at })
      .where(and(eq(users.id, userId), isNull(users.deletionRequestedAt)))
      .returning({ id: users.id });
    if (won) {
      const lang = (await this.db.select({ lang: pushTokens.lang }).from(pushTokens).where(eq(pushTokens.userId, userId)).limit(1))[0]?.lang === 'en' ? 'en' : 'ar';
      const text = lang === 'en' ? `🗑 Please delete my account.${reason ? `\n${reason}` : ''}` : `🗑 أرجو حذف حسابي.${reason ? `\n${reason}` : ''}`;
      await this.support.open({ userId, role }, { category: 'account', text });
    }
    return { requestedAt: at.toISOString() };
  }

  /**
   * The office erases a seller's or driver's personal details. Refused while orders are open
   * or money is owed either way. Orders, money records and signed contracts stay, without the
   * person's name, phone or papers.
   */
  async deleteAccount(actorId: string, userId: string) {
    const [u] = await this.db.select().from(users).where(eq(users.id, userId));
    if (!u || (u.role !== 'seller' && u.role !== 'driver')) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (u.deletedAt) return { deletedAt: u.deletedAt.toISOString() };

    const open = await this.db.execute<{ n: number }>(sql`
      select count(*)::int as n from orders
      where (seller_id = ${userId} or driver_id = ${userId}) and status in (${sql.join(OPEN_ORDER.map((s) => sql`${s}`), sql`, `)})`);
    if (open.rows[0].n > 0) throw new ApiError('has_active_orders', HttpStatus.CONFLICT, { orders: open.rows[0].n });
    const balances = await this.db.execute<{ account: string; n: string }>(sql`
      select account, sum(amount)::text as n from ledger_entries where party_id = ${userId} and account <> 'seller_credit' group by account having sum(amount) <> 0`);
    const [dp] = await this.db.select({ owed: driverProfiles.cashOwed }).from(driverProfiles).where(eq(driverProfiles.userId, userId));
    if (balances.rows.length || (dp && dp.owed !== 0)) {
      throw new ApiError('balance_not_settled', HttpStatus.CONFLICT, { balances: Object.fromEntries(balances.rows.map((b) => [b.account, Number(b.n)])) });
    }

    const now = new Date();
    const papers = await this.db.transaction(async (tx) => {
      // Delivery credit is not money owed to the shop: it ends with the account.
      const credit = await shopCredit(tx, userId);
      await post(tx, { kind: 'adjustment', note: 'account deleted' }, [
        { account: 'seller_credit', partyId: userId, amount: credit },
        { account: 'revenue', amount: -credit },
      ]);
      await tx
        .update(users)
        .set({ phone: `deleted:${userId}`, name: null, inviteCode: null, passwordHash: null, mustChangePassword: false, status: 'suspended', deletedAt: now, deletionRequestedAt: u.deletionRequestedAt ?? now, updatedAt: now })
        .where(eq(users.id, userId));
      await tx
        .update(sellerProfiles)
        .set({ shopName: null, pageUrl: null, deal: null, payoutBankName: null, payoutAccountName: null, payoutAccountNumber: null, updatedAt: now })
        .where(eq(sellerProfiles.userId, userId));
      await tx
        .update(driverProfiles)
        .set({ plate: null, vehicleModel: null, nationalId: null, licenceNumber: null, notes: null, online: false, onlineSince: null, lastLat: null, lastLng: null, lastAccuracy: null, lastLocationAt: null, updatedAt: now })
        .where(eq(driverProfiles.userId, userId));
      await tx.delete(shareCards).where(eq(shareCards.userId, userId));
      await tx.delete(pickupAddresses).where(eq(pickupAddresses.sellerId, userId));
      await tx.delete(pushTokens).where(eq(pushTokens.userId, userId));
      await tx.delete(refreshTokens).where(eq(refreshTokens.userId, userId));
      await tx.delete(deviceKeys).where(eq(deviceKeys.userId, userId));
      await tx.delete(passkeys).where(eq(passkeys.userId, userId));
      const signed = tx.select({ id: driverContracts.signaturePhotoId }).from(driverContracts);
      const removed = await tx
        .delete(photos)
        .where(
          and(
            eq(photos.driverId, userId),
            inArray(photos.kind, [...DRIVER_PAPERS]),
            isNull(photos.orderId),
            sql`${photos.id} not in (${signed})`,
            sql`not exists (select 1 from ${supportMessages} sm where sm.photo_id = ${photos.id})`,
          ),
        )
        .returning({ key: photos.storageKey });
      await tx.insert(auditLog).values({ actorId, action: 'account.delete', targetId: userId, data: { role: u.role } });
      return removed;
    });
    for (const p of papers) await this.files.remove(p.key).catch(() => undefined);
    return { deletedAt: now.toISOString() };
  }
}
