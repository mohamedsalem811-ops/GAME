import { Inject, Injectable } from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { AUTO_SETUP_ITEMS, SETUP_ITEMS, SetupItem, SetupStatus } from '@wasly/shared';
import { APP_CONFIG, AppConfig } from '../config';
import { DB, Db } from '../db/database';
import { appSettings, auditLog } from '../db/schema';
import { LoginSmsService } from '../auth/login-sms.service';
import { DriversService } from '../drivers/drivers.service';

export const SETUP_DONE_KEY = 'setup_done';
type DoneMap = Partial<Record<SetupItem, { at: string; by: string }>>;

/** The super admin's to-do list before the pilot, shown as a badge in the dashboard. */
@Injectable()
export class SetupService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly loginSms: LoginSmsService,
    private readonly drivers: DriversService,
  ) {}

  async status(): Promise<SetupStatus[]> {
    const marked = await this.marked();
    const office = await this.drivers.office();
    const auto: Record<string, boolean> = {
      office: Boolean(office.address && office.hours),
      login_sms: (await this.loginSms.settings()).enabled,
      google_maps: Boolean(this.config.GOOGLE_MAPS_API_KEY),
    };
    return SETUP_ITEMS.map((key) => {
      const isAuto = AUTO_SETUP_ITEMS.includes(key);
      return {
        key,
        auto: isAuto,
        done: isAuto ? auto[key] : Boolean(marked[key]),
        doneAt: isAuto ? null : (marked[key]?.at ?? null),
      };
    });
  }

  async mark(actorId: string, key: SetupItem, done: boolean): Promise<SetupStatus[]> {
    if (AUTO_SETUP_ITEMS.includes(key)) return this.status();
    const marked = await this.marked();
    if (done) marked[key] = { at: new Date().toISOString(), by: actorId };
    else delete marked[key];
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: SETUP_DONE_KEY, value: marked, updatedBy: actorId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value: marked, updatedBy: actorId, updatedAt: new Date() } });
      await tx.insert(auditLog).values({ actorId, action: 'setup.mark', data: { key, done } });
    });
    return this.status();
  }

  private async marked(): Promise<DoneMap> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, SETUP_DONE_KEY) });
    return { ...((row?.value as DoneMap | undefined) ?? {}) };
  }
}
