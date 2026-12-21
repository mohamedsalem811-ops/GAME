import { Inject, Injectable } from '@nestjs/common';
import { eq, sql } from 'drizzle-orm';
import { AUTO_SETUP_ITEMS, SETUP_ITEMS, SetupItem, setupPhase, SetupStatus } from '@wasly/shared';
import { readFinanceSettings } from '../money/finance-settings';
import { APP_CONFIG, AppConfig } from '../config';
import { DB, Db } from '../db/database';
import { appSettings, auditLog } from '../db/schema';
import { DriversService } from '../drivers/drivers.service';
import { WhatsappClient } from '../whatsapp/whatsapp-client';
import { WebsiteService } from '../website/website.service';

export const SETUP_DONE_KEY = 'setup_done';
type DoneMap = Partial<Record<SetupItem, { at: string; by: string }>>;

/** The super admin's to-do list before the pilot, shown as a badge in the dashboard. */
@Injectable()
export class SetupService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    private readonly drivers: DriversService,
    private readonly website: WebsiteService,
    private readonly whatsapp: WhatsappClient,
  ) {}

  async status(): Promise<SetupStatus[]> {
    const marked = await this.marked();
    const office = await this.drivers.office();
    const finance = await readFinanceSettings(this.db);
    const site = await this.website.settings();
    const auto: Record<string, boolean> = {
      office: Boolean(office.address && office.hours),
      cash_point: Boolean(finance.cashPoint.address && finance.cashPoint.hours),
      bank_account: Boolean(finance.bank.bankName && finance.bank.accountName && (finance.bank.accountNumber || finance.bank.iban)),
      whatsapp: this.whatsapp.configured,
      bank_payouts: finance.banks.length > 0,
      google_maps: Boolean(this.config.GOOGLE_MAPS_API_KEY),
      map_tiles: Boolean(this.config.MAP_TILE_URL || this.config.GOOGLE_MAPS_WEB_KEY),
      offsite_backups: Boolean(this.config.RCLONE_CONFIG_OFFSITE_TYPE),
      website: site.showPrices && Boolean(site.supportWhatsapp),
    };
    return SETUP_ITEMS.map((key) => {
      const isAuto = AUTO_SETUP_ITEMS.includes(key);
      return {
        key,
        auto: isAuto,
        done: isAuto ? auto[key] : Boolean(marked[key]),
        doneAt: isAuto ? null : (marked[key]?.at ?? null),
        phase: setupPhase(key),
      };
    });
  }

  async mark(actorId: string, key: SetupItem, done: boolean): Promise<SetupStatus[]> {
    if (AUTO_SETUP_ITEMS.includes(key)) return this.status();
    // Changes only this item inside the stored list, so two people marking different items at once both count.
    const entry = { [key]: { at: new Date().toISOString(), by: actorId } };
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: SETUP_DONE_KEY, value: done ? entry : {}, updatedBy: actorId })
        .onConflictDoUpdate({
          target: appSettings.key,
          set: {
            value: done ? sql`${appSettings.value} || ${JSON.stringify(entry)}::jsonb` : sql`${appSettings.value} - ${key}::text`,
            updatedBy: actorId,
            updatedAt: new Date(),
          },
        });
      await tx.insert(auditLog).values({ actorId, action: 'setup.mark', data: { key, done } });
    });
    return this.status();
  }

  private async marked(): Promise<DoneMap> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, SETUP_DONE_KEY) });
    return { ...((row?.value as DoneMap | undefined) ?? {}) };
  }
}
