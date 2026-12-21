import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { APP_CONFIG, AppConfig } from '../config';
import { KV_STORE, KvStore } from '../common/kv-store';
import { tripoliHour, tripoliToday } from '../common/tripoli-day';
import { DB, Db } from '../db/database';
import { FinanceService } from '../money/finance.service';
import { PushService } from '../push/push.service';

/** The day's summary goes out from this hour, Tripoli time. */
const SUMMARY_HOUR = 21;

export interface SellerDay {
  sellerId: string;
  delivered: number;
  /** Not delivered today: on the way back, or back with the seller. */
  notDelivered: number;
  /** Still with a driver or waiting for one. */
  open: number;
  /** Cash collected today at the door for this seller's goods, in dirhams. */
  collected: number;
}

/**
 * Each evening, sellers who had orders that day get one push: how many arrived, how many didn't,
 * what is still on the way, and what they can withdraw now.
 */
@Injectable()
export class SellerSummaryService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(SellerSummaryService.name);
  private timer?: NodeJS.Timeout;

  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(KV_STORE) private readonly kv: KvStore,
    private readonly finance: FinanceService,
    private readonly push: PushService,
  ) {}

  onModuleInit() {
    if (this.config.NODE_ENV === 'test') return;
    const run = () => this.run().catch((e) => this.log.error(`seller summaries failed: ${e}`));
    setTimeout(run, 150_000).unref();
    this.timer = setInterval(run, 15 * 60_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  /** The day's numbers for every seller who had an order that day. */
  async day(today: string): Promise<SellerDay[]> {
    const on = (col: string) => sql.raw(`(${col} at time zone 'Africa/Tripoli')::date`);
    const res = await this.db.execute<{ seller_id: string; delivered: number; not_delivered: number; open: number; collected: number }>(sql`
      select seller_id,
        count(*) filter (where status = 'delivered' and ${on('delivered_at')} = ${today}::date)::int as delivered,
        count(*) filter (where (status in ('failed', 'returned') and coalesce(${on('returned_at')}, ${on('failed_at')}) = ${today}::date))::int as not_delivered,
        count(*) filter (where status in ('awaiting_location', 'pending', 'assigned', 'picked_up'))::int as open,
        coalesce(sum(goods_amount) filter (where status = 'delivered' and payment_method = 'cash' and ${on('delivered_at')} = ${today}::date), 0)::int as collected
      from orders
      where ${on('created_at')} = ${today}::date
         or ${on('delivered_at')} = ${today}::date
         or ${on('failed_at')} = ${today}::date
         or ${on('returned_at')} = ${today}::date
      group by seller_id`);
    return res.rows
      .map((r) => ({ sellerId: r.seller_id, delivered: r.delivered, notDelivered: r.not_delivered, open: r.open, collected: r.collected }))
      .filter((d) => d.delivered + d.notDelivered + d.open > 0);
  }

  async run(now = new Date()): Promise<number> {
    if (tripoliHour(now) < SUMMARY_HOUR) return 0;
    const today = tripoliToday(now);
    let sent = 0;
    for (const d of await this.day(today)) {
      const key = `summary:${today}:${d.sellerId}`;
      if (await this.kv.get(key)) continue;
      await this.kv.set(key, '1', 2 * 86_400);
      const money = await this.finance.sellerMoney(d.sellerId);
      this.push.sellerSummary(d, money.available);
      sent++;
    }
    return sent;
  }
}
