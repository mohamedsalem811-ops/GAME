import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { and, eq, or, sql } from 'drizzle-orm';
import { DOC_EXPIRY_REMIND_DAYS, DOC_EXPIRY_WARN_DAYS, DOCS_NEEDED_TO_DRIVE, documentExpiry } from '@wasly/shared';
import { APP_CONFIG, AppConfig } from '../config';
import { KV_STORE, KvStore } from '../common/kv-store';
import { tripoliHour, tripoliToday } from '../common/tripoli-day';
import { DB, Db } from '../db/database';
import { auditLog, driverProfiles, orderOffers, users } from '../db/schema';
import { PushService } from '../push/push.service';

/** Reminders are sent from this hour (Tripoli time), so nobody is woken at night. */
const FROM_HOUR = 9;

/**
 * Driver documents with an end date: the driver is reminded 30, 14, 7, 3 and 1 days before and on
 * the day, then weekly once ended. An ended licence or vehicle papers takes the driver offline.
 */
@Injectable()
export class DocumentExpiryService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(DocumentExpiryService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(KV_STORE) private readonly kv: KvStore,
    private readonly push: PushService,
  ) {}

  onModuleInit() {
    if (this.config.NODE_ENV === 'test') return;
    const run = () => this.run().catch((e) => this.log.error(`document reminders failed: ${e}`));
    setTimeout(run, 120_000).unref();
    this.timer = setInterval(run, 3600_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async run(now = new Date()): Promise<{ reminded: number; offline: number }> {
    // Taking a driver offline happens at any hour; only the reminders wait for the morning.
    const quiet = tripoliHour(now) < FROM_HOUR;
    const today = tripoliToday(now);
    const soon = sql`(${today}::date + ${DOC_EXPIRY_WARN_DAYS}::int)`;
    const rows = await this.db
      .select({
        id: users.id,
        online: driverProfiles.online,
        idExpiresOn: driverProfiles.idExpiresOn,
        licenceExpiresOn: driverProfiles.licenceExpiresOn,
        vehiclePapersExpiresOn: driverProfiles.vehiclePapersExpiresOn,
      })
      .from(users)
      .innerJoin(driverProfiles, eq(driverProfiles.userId, users.id))
      .where(
        and(
          eq(users.role, 'driver'),
          eq(users.status, 'active'),
          or(sql`${driverProfiles.idExpiresOn} <= ${soon}`, sql`${driverProfiles.licenceExpiresOn} <= ${soon}`, sql`${driverProfiles.vehiclePapersExpiresOn} <= ${soon}`),
        ),
      );
    let reminded = 0;
    let offline = 0;
    for (const d of rows) {
      const ended = documentExpiry(d, today).filter((e) => e.daysLeft < 0 && DOCS_NEEDED_TO_DRIVE.includes(e.doc));
      if (ended.length && d.online) {
        await this.db.update(driverProfiles).set({ online: false, onlineSince: null, updatedAt: now }).where(eq(driverProfiles.userId, d.id));
        await this.db
          .update(orderOffers)
          .set({ status: 'withdrawn', respondedAt: now })
          .where(and(eq(orderOffers.driverId, d.id), eq(orderOffers.status, 'open')));
        await this.db.insert(auditLog).values({ actorId: null, action: 'driver.offline_document', targetId: d.id, data: { documents: ended.map((e) => e.doc) } });
        offline++;
      }
      if (quiet) continue;
      for (const e of documentExpiry(d, today)) {
        const due = e.daysLeft >= 0 ? (DOC_EXPIRY_REMIND_DAYS as readonly number[]).includes(e.daysLeft) : -e.daysLeft % 7 === 1;
        if (!due) continue;
        const key = `docexp:${d.id}:${e.doc}:${e.expiresOn}:${e.daysLeft}`;
        if (await this.kv.get(key)) continue;
        await this.kv.set(key, '1', 3 * 86_400);
        this.push.documentExpiry(d.id, e.doc, e.daysLeft, e.daysLeft < 0 && DOCS_NEEDED_TO_DRIVE.includes(e.doc));
        reminded++;
      }
    }
    return { reminded, offline };
  }
}
