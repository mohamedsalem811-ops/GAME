import { Inject, Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import { DEMAND_REFRESH_MINUTES, DEMAND_WEEKS, demandLevel, DemandView, GeoPolygon } from '@wasly/shared';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';

const STEP_MS = DEMAND_REFRESH_MINUTES * 60_000;

/**
 * Where the next hour's orders are likely to come from, for drivers choosing where to wait: the same
 * hour on the same weekday over the last four weeks, averaged, plus the orders waiting now.
 * Numbers per zone only; no shop, no customer.
 */
@Injectable()
export class DemandService {
  constructor(
    @Inject(DB) private readonly db: Db,
    @Inject(KV_STORE) private readonly kv: KvStore,
  ) {}

  async view(now = new Date()): Promise<DemandView> {
    const at = new Date(Math.floor(now.getTime() / STEP_MS) * STEP_MS);
    const key = `demand:${at.toISOString()}`;
    const saved = await this.kv.get(key);
    if (saved) return JSON.parse(saved) as DemandView;
    const view = await this.work(at);
    await this.kv.set(key, JSON.stringify(view), 2 * DEMAND_REFRESH_MINUTES * 60);
    return view;
  }

  private async work(at: Date): Promise<DemandView> {
    const res = await this.db.execute<{ id: string; name_ar: string; name_en: string; polygon: GeoPolygon; expected: string; waiting: number }>(sql`
      with weeks as (
        select ${at.toISOString()}::timestamptz - make_interval(days => 7 * k) as t from generate_series(1, ${DEMAND_WEEKS}::int) k),
      -- A young service has fewer weeks to average; weeks before its first order don't count.
      used as (select t from weeks where t + interval '1 hour' > (select min(created_at) from orders)),
      past as (
        select o.pickup_zone_id as zone, count(*)::numeric as n
        from orders o join used on o.created_at >= used.t and o.created_at < used.t + interval '1 hour' group by 1),
      waiting as (
        select o.pickup_zone_id as zone, count(*)::int as n from orders o
        where o.status = 'pending' and o.driver_id is null and (o.ready_from is null or o.ready_from < ${at.toISOString()}::timestamptz + interval '1 hour') group by 1)
      select z.id, z.name_ar, z.name_en, z.polygon,
        coalesce(past.n / greatest(1, (select count(*) from used)), 0) as expected, coalesce(waiting.n, 0)::int as waiting
      from zones z left join past on past.zone = z.id left join waiting on waiting.zone = z.id
      where z.active order by (coalesce(past.n / greatest(1, (select count(*) from used)), 0) + coalesce(waiting.n, 0)) desc, z.sort_order`);
    return {
      at: at.toISOString(),
      zones: res.rows.map((r) => {
        const expected = Math.round(Number(r.expected) * 10) / 10;
        return { id: r.id, nameAr: r.name_ar, nameEn: r.name_en, polygon: r.polygon, expected, waiting: r.waiting, level: demandLevel(Number(r.expected), r.waiting) };
      }),
    };
  }
}
