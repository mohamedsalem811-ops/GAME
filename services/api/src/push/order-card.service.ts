import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { CARD_MIN_CHANGE_MINUTES, CARD_REFRESH_MINUTES } from '@wasly/shared';
import { KV_STORE, KvStore } from '../common/kv-store';
import { APP_CONFIG, AppConfig } from '../config';
import { DB, Db } from '../db/database';
import { orders, pushTokens } from '../db/schema';
import { FeaturesService } from '../features/features.service';
import { TrackingService } from '../orders/tracking.service';
import { PushService } from './push.service';

const EVERY_MS = 60_000;
/** An older position says nothing about when the driver arrives. */
const FRESH_MS = 10 * 60_000;
type Last = { stage: string; eta: number | null; at: number };

/**
 * The order card on the shop's lock screen: while a driver is on the way, the card is sent again,
 * without a sound, when the time of arrival moves. The steps themselves (accepted, picked up,
 * delivered) go out at once from PushService.seller, on the same card.
 */
@Injectable()
export class OrderCardService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(OrderCardService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(KV_STORE) private readonly kv: KvStore,
    private readonly features: FeaturesService,
    private readonly tracking: TrackingService,
    private readonly push: PushService,
  ) {}

  onModuleInit() {
    if (this.config.NODE_ENV === 'test') return;
    this.timer = setInterval(() => this.locked().catch((e) => this.log.error(`order cards failed: ${e}`)), EVERY_MS);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async locked() {
    if ((await this.kv.incr('order-card:lock', EVERY_MS / 1000 - 5)) > 1) return;
    await this.run();
  }

  /** One round. Returns how many cards were sent. */
  async run(now = new Date()): Promise<number> {
    if ((await this.features.settings()).switches.orderCard.mode === 'off') return 0;
    const open = await this.db
      .select()
      .from(orders)
      .where(
        and(
          inArray(orders.status, ['assigned', 'picked_up']),
          sql`exists (select 1 from ${pushTokens} where ${pushTokens.userId} = ${orders.sellerId} and ${pushTokens.orderCard} is not null)`,
        ),
      )
      .limit(500);
    let sent = 0;
    for (const o of open) {
      if (!(await this.features.on('orderCard', o.sellerId))) continue;
      const live = await this.tracking.cardOf(o);
      const fresh = live.driverAt && now.getTime() - Date.parse(live.driverAt.at) < FRESH_MS;
      const eta = fresh && live.etaMinutes !== null ? now.getTime() + live.etaMinutes * 60_000 : null;
      const atShop = o.status === 'assigned' && !!o.arrivedPickupAt;
      const stage = atShop ? 'at_shop' : live.stage;
      const key = `order-card:${o.id}`;
      const raw = await this.kv.get(key);
      const last = raw ? (JSON.parse(raw) as Last) : null;
      const waiting = atShop || live.stage === 'arrived';
      if (!waiting && eta === null) continue;
      if (last && last.stage === stage) {
        if (waiting) continue;
        const moved = last.eta === null ? Infinity : Math.abs(eta! - last.eta) / 60_000;
        const old = (now.getTime() - last.at) / 60_000 >= CARD_REFRESH_MINUTES;
        if (moved < CARD_MIN_CHANGE_MINUTES && !(old && moved >= 1)) continue;
      }
      await this.kv.set(key, JSON.stringify({ stage, eta, at: now.getTime() } satisfies Last), 24 * 3600);
      this.push.orderCard(o, { stage, progress: live.progress, arrivesAt: eta ? new Date(eta) : null });
      sent++;
    }
    return sent;
  }
}
