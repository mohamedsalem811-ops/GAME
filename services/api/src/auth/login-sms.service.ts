import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { EMPTY_STORE_REVIEW, StoreReviewSettings, storeReviewSchema } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, users } from '../db/schema';

export const LOGIN_SMS_KEY = 'login_sms';
export const STORE_REVIEW_KEY = 'store_review';
const tripoliDay = (d: Date) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Tripoli' }).format(d);

export interface LoginSmsSettings {
  /** Off: login codes are not sent by SMS; the super admin reads them in the dashboard. */
  enabled: boolean;
}

/**
 * Whether login codes go out by SMS. The super admin can turn SMS off while
 * the apps are being built, so testing does not spend SMS credit.
 */
@Injectable()
export class LoginSmsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  async settings(): Promise<LoginSmsSettings> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, LOGIN_SMS_KEY) });
    return { enabled: (row?.value as Partial<LoginSmsSettings> | undefined)?.enabled !== false };
  }

  async update(actorId: string, value: LoginSmsSettings): Promise<LoginSmsSettings> {
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: LOGIN_SMS_KEY, value, updatedBy: actorId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actorId, updatedAt: new Date() } });
      await tx.insert(auditLog).values({ actorId, action: 'settings.login_sms', data: value });
    });
    return value;
  }

  /** The super admin always gets a real SMS, so they can never be locked out. */
  async shouldSend(phone: string): Promise<boolean> {
    if ((await this.settings()).enabled) return true;
    const user = await this.db.query.users.findFirst({ where: eq(users.phone, phone), columns: { role: true } });
    return user?.role === 'super_admin';
  }

  /* ---- Store review access ---- */

  async storeReview(): Promise<StoreReviewSettings> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, STORE_REVIEW_KEY) });
    const parsed = storeReviewSchema.safeParse(row?.value ?? EMPTY_STORE_REVIEW);
    return parsed.success ? parsed.data : EMPTY_STORE_REVIEW;
  }

  async updateStoreReview(actorId: string, value: StoreReviewSettings, now = new Date()): Promise<StoreReviewSettings> {
    const on = value.phones.length > 0;
    if (on && (!value.code || !value.until)) throw new ApiError('invalid_input', HttpStatus.BAD_REQUEST, { issues: [value.code ? 'until' : 'code'] });
    const latest = new Date(now.getTime() + 60 * 24 * 3600_000);
    if (on && (value.until < tripoliDay(now) || value.until > tripoliDay(latest))) throw new ApiError('invalid_input', HttpStatus.BAD_REQUEST, { issues: ['until'] });
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: STORE_REVIEW_KEY, value, updatedBy: actorId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actorId, updatedAt: new Date() } });
      // The code itself stays out of the audit log.
      await tx.insert(auditLog).values({ actorId, action: 'settings.store_review', data: { phones: value.phones, until: value.until } });
    });
    return value;
  }

  /** The fixed code for a listed reviewer phone, while it is valid; otherwise null. */
  async reviewCode(phone: string, now = new Date()): Promise<string | null> {
    const r = await this.storeReview();
    if (!r.code || !r.until || !r.phones.includes(phone) || tripoliDay(now) > r.until) return null;
    return r.code;
  }
}
