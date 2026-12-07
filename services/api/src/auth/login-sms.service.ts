import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, users } from '../db/schema';

export const LOGIN_SMS_KEY = 'login_sms';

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
}
