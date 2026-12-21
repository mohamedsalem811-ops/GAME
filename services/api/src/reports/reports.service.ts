import { Inject, Injectable } from '@nestjs/common';
import { sql, SQL } from 'drizzle-orm';
import { orderCode, ReportQuery, ReportView } from '@wasly/shared';
import { DB, Db } from '../db/database';

const TZ = 'Africa/Tripoli';
const num = (v: unknown) => Number(v ?? 0);
const minutesOrNull = (v: unknown) => (v === null || v === undefined ? null : Math.round(Number(v) * 10) / 10);

/** Orders that did not reach the recipient. */
const FAILED = sql`('failed', 'returned')`;

/**
 * Reports for the dashboard. Orders count on the day they were placed (in Tripoli),
 * money on the day it was booked in the ledger.
 */
@Injectable()
export class ReportsService {
  constructor(@Inject(DB) private readonly db: Db) {}

  private async rows<T>(q: SQL): Promise<T[]> {
    return (await this.db.execute(q)).rows as T[];
  }

  /** The period's bounds as timestamps: the start of `from` and the end of `to`, in Tripoli. */
  private bounds(q: ReportQuery) {
    const start = sql`((${q.from}::date)::timestamp at time zone ${TZ})`;
    const end = sql`(((${q.to}::date) + 1)::timestamp at time zone ${TZ})`;
    return { start, end, inRange: (col: SQL) => sql`${col} >= ${start} and ${col} < ${end}` };
  }

  async report(q: ReportQuery, withMoney: boolean): Promise<ReportView> {
    const { inRange } = this.bounds(q);
    const o = inRange(sql`o.created_at`);

    const [totals] = await this.rows<Record<string, unknown>>(sql`
      select count(*) as orders,
        count(*) filter (where o.status = 'delivered') as delivered,
        count(*) filter (where o.status = 'cancelled') as cancelled,
        count(*) filter (where o.status in ${FAILED}) as failed,
        count(distinct o.seller_id) as active_sellers,
        count(distinct o.driver_id) filter (where o.status = 'delivered') as active_drivers,
        avg(o.rating_stars) as rating,
        count(o.rating_stars) as ratings,
        percentile_cont(0.5) within group (order by extract(epoch from o.assigned_at - coalesce(o.dispatch_started_at, o.created_at)) / 60) filter (where o.assigned_at is not null) as to_assign,
        percentile_cont(0.5) within group (order by extract(epoch from o.picked_up_at - o.assigned_at) / 60) filter (where o.picked_up_at is not null and o.assigned_at is not null) as to_pickup,
        percentile_cont(0.5) within group (order by extract(epoch from o.delivered_at - o.picked_up_at) / 60) filter (where o.delivered_at is not null and o.picked_up_at is not null) as on_road,
        percentile_cont(0.5) within group (order by extract(epoch from o.delivered_at - o.created_at) / 60) filter (where o.delivered_at is not null) as total,
        coalesce(sum((o.quote->>'delivery')::int) filter (where o.status = 'delivered'), 0) as delivery_value,
        coalesce(sum(o.goods_amount) filter (where o.status = 'delivered' and o.payment_method <> 'prepaid'), 0) as goods_value,
        coalesce(sum((o.quote->>'driverShare')::int) filter (where o.status = 'delivered'), 0) as driver_earnings
      from orders o where ${o}`);
    const [{ n: newSellers }] = await this.rows<{ n: number }>(sql`select count(*) as n from users u where u.role = 'seller' and ${inRange(sql`u.created_at`)}`);

    const days = await this.rows<{ date: string; orders: number; delivered: number; cancelled: number; failed: number; revenue: number }>(sql`
      with d as (select generate_series(${q.from}::date, ${q.to}::date, interval '1 day')::date as date),
      od as (
        select (o.created_at at time zone ${TZ})::date as date, count(*) as orders,
          count(*) filter (where o.status = 'delivered') as delivered,
          count(*) filter (where o.status = 'cancelled') as cancelled,
          count(*) filter (where o.status in ${FAILED}) as failed
        from orders o where ${o} group by 1),
      rd as (
        select (l.created_at at time zone ${TZ})::date as date, -sum(l.amount) as revenue
        from ledger_entries l where l.account = 'revenue' and ${inRange(sql`l.created_at`)} group by 1)
      select to_char(d.date, 'YYYY-MM-DD') as date, coalesce(od.orders, 0) as orders, coalesce(od.delivered, 0) as delivered,
        coalesce(od.cancelled, 0) as cancelled, coalesce(od.failed, 0) as failed, coalesce(rd.revenue, 0) as revenue
      from d left join od using (date) left join rd using (date) order by d.date`);

    const hourRows = await this.rows<{ h: number; n: number }>(sql`
      select extract(hour from o.created_at at time zone ${TZ})::int as h, count(*) as n from orders o where ${o} group by 1`);
    const hours = Array.from({ length: 24 }, (_, h) => num(hourRows.find((r) => num(r.h) === h)?.n));

    const weekRows = await this.rows<{ d: number; h: number; n: number }>(sql`
      select ((extract(dow from o.created_at at time zone ${TZ})::int + 1) % 7) as d, extract(hour from o.created_at at time zone ${TZ})::int as h, count(*) as n
      from orders o where ${o} group by 1, 2`);
    const week = Array.from({ length: 7 }, () => Array<number>(24).fill(0));
    for (const r of weekRows) week[num(r.d)][num(r.h)] = num(r.n);

    const noDriver = await this.rows<{ id: string | null; name_ar: string | null; name_en: string | null; orders: number }>(sql`
      select z.id, z.name_ar, z.name_en, count(*) as orders
      from orders o left join zones z on z.id = o.pickup_zone_id
      where ${o} and o.status = 'cancelled' and o.no_driver_at is not null and o.driver_id is null
      group by z.id, z.name_ar, z.name_en order by orders desc`);

    const zones = await this.rows<{ id: string | null; name_ar: string | null; name_en: string | null; orders: number; delivered: number }>(sql`
      select z.id, z.name_ar, z.name_en, count(*) as orders, count(*) filter (where o.status = 'delivered') as delivered
      from orders o left join zones z on z.id = o.drop_zone_id where ${o}
      group by z.id, z.name_ar, z.name_en order by orders desc limit 30`);

    const sellers = await this.rows<{ id: string; name: string | null; orders: number; delivered: number; delivery_value: number }>(sql`
      select u.id, coalesce(sp.shop_name, u.name) as name, count(*) as orders,
        count(*) filter (where o.status = 'delivered') as delivered,
        coalesce(sum((o.quote->>'delivery')::int) filter (where o.status = 'delivered'), 0) as delivery_value
      from orders o join users u on u.id = o.seller_id left join seller_profiles sp on sp.user_id = u.id
      where ${o} group by u.id, sp.shop_name, u.name order by orders desc limit 10`);

    const drivers = await this.rows<{ id: string; name: string | null; phone: string; delivered: number; failed: number; rating: number | null; earnings: number; on_road: number | null; sent_later: number }>(sql`
      select u.id, u.name, u.phone,
        count(*) filter (where o.status = 'delivered') as delivered,
        count(*) filter (where o.status in ${FAILED}) as failed,
        avg(o.rating_stars) as rating,
        coalesce(sum((o.quote->>'driverShare')::int) filter (where o.status = 'delivered'), 0) as earnings,
        percentile_cont(0.5) within group (order by extract(epoch from o.delivered_at - o.picked_up_at) / 60) filter (where o.delivered_at is not null and o.picked_up_at is not null) as on_road,
        count(*) filter (where exists (select 1 from order_events e where e.order_id = o.id and e.actor_id = o.driver_id and e.data->>'savedOffline' = 'true')) as sent_later
      from orders o join users u on u.id = o.driver_id where ${o}
      group by u.id, u.name, u.phone order by delivered desc, failed asc limit 20`);

    const [support] = await this.rows<Record<string, unknown>>(sql`
      with t as (select * from support_tickets t where ${inRange(sql`t.created_at`)})
      select count(*) as opened,
        count(*) filter (where t.status = 'resolved') as resolved,
        count(*) filter (where t.claim_status is not null) as claims,
        coalesce(sum(t.claim_approved) filter (where t.claim_status = 'approved'), 0) as claims_approved,
        percentile_cont(0.5) within group (order by (
          select extract(epoch from min(m.created_at) - t.created_at) / 60 from support_messages m
          where m.ticket_id = t.id and m.from_role = 'staff' and not m.internal)) as first_reply
      from t where t.opener_role <> 'staff'`);

    let money: ReportView['money'] = null;
    if (withMoney) {
      const [r] = await this.rows<Record<string, unknown>>(sql`
        select coalesce(-sum(l.amount), 0) as revenue,
          coalesce(-sum(l.amount) filter (where l.kind = 'delivery'), 0) as deliveries,
          coalesce(-sum(l.amount) filter (where l.kind in ('cancellation_fee', 'return_fee', 'waiting_fee', 'try_fee')), 0) as fees
        from ledger_entries l where l.account = 'revenue' and ${inRange(sql`l.created_at`)}`);
      const [c] = await this.rows<{ n: number }>(sql`
        select coalesce(sum(t.claim_approved), 0) as n from support_tickets t where t.claim_status = 'approved' and ${inRange(sql`t.claim_decided_at`)}`);
      money = {
        revenue: num(r.revenue),
        revenueDeliveries: num(r.deliveries),
        revenueFees: num(r.fees),
        revenueOther: num(r.revenue) - num(r.deliveries) - num(r.fees),
        deliveryValue: num(totals.delivery_value),
        goodsValue: num(totals.goods_value),
        driverEarnings: num(totals.driver_earnings),
        claimsApproved: num(c.n),
      };
    }

    const delivered = num(totals.delivered);
    const failed = num(totals.failed);
    const ordersN = num(totals.orders);
    return {
      from: q.from,
      to: q.to,
      totals: {
        orders: ordersN,
        delivered,
        cancelled: num(totals.cancelled),
        failed,
        open: ordersN - delivered - failed - num(totals.cancelled),
        successRate: delivered + failed ? Math.round((delivered / (delivered + failed)) * 1000) / 10 : null,
        activeSellers: num(totals.active_sellers),
        newSellers: num(newSellers),
        activeDrivers: num(totals.active_drivers),
        rating: totals.rating === null ? null : Math.round(Number(totals.rating) * 10) / 10,
        ratings: num(totals.ratings),
      },
      times: {
        toAssign: minutesOrNull(totals.to_assign),
        toPickup: minutesOrNull(totals.to_pickup),
        onTheRoad: minutesOrNull(totals.on_road),
        total: minutesOrNull(totals.total),
      },
      money,
      days: days.map((d) => ({
        date: d.date,
        orders: num(d.orders),
        delivered: num(d.delivered),
        cancelled: num(d.cancelled),
        failed: num(d.failed),
        revenue: withMoney ? num(d.revenue) : null,
      })),
      hours,
      week,
      noDriver: noDriver.map((z) => ({ id: z.id, nameAr: z.name_ar, nameEn: z.name_en, orders: num(z.orders) })),
      zones: zones.map((z) => ({ id: z.id, nameAr: z.name_ar, nameEn: z.name_en, orders: num(z.orders), delivered: num(z.delivered) })),
      sellers: sellers.map((s) => ({ id: s.id, name: s.name, orders: num(s.orders), delivered: num(s.delivered), deliveryValue: withMoney ? num(s.delivery_value) : 0 })),
      drivers: drivers.map((d) => ({
        id: d.id,
        name: d.name,
        phone: d.phone,
        delivered: num(d.delivered),
        failed: num(d.failed),
        rating: d.rating === null ? null : Math.round(Number(d.rating) * 10) / 10,
        earnings: withMoney ? num(d.earnings) : 0,
        onTheRoad: minutesOrNull(d.on_road),
        sentLater: num(d.sent_later),
      })),
      support: {
        opened: num(support.opened),
        resolved: num(support.resolved),
        firstReply: minutesOrNull(support.first_reply),
        claims: num(support.claims),
        claimsApproved: withMoney ? num(support.claims_approved) : 0,
      },
    };
  }

  /** Every order placed in the period, one row each, for a spreadsheet. */
  async ordersCsv(q: ReportQuery, withMoney: boolean): Promise<string> {
    const { inRange } = this.bounds(q);
    const rows = await this.rows<Record<string, unknown>>(sql`
      select o.number, to_char(o.created_at at time zone ${TZ}, 'YYYY-MM-DD HH24:MI') as placed, o.status,
        coalesce(sp.shop_name, s.name) as seller, s.phone as seller_phone,
        pz.name_en as pickup_zone, dz.name_en as drop_zone, o.vehicle, o.payment_method, o.fee_payer,
        d.name as driver, d.phone as driver_phone,
        to_char(o.delivered_at at time zone ${TZ}, 'YYYY-MM-DD HH24:MI') as delivered,
        round(extract(epoch from o.delivered_at - o.created_at) / 60) as minutes,
        o.goods_amount, (o.quote->>'delivery')::int as delivery, (o.quote->>'driverShare')::int as driver_share,
        (o.quote->>'platformKeeps')::int as wasly_keeps, o.cancellation_fee, o.rating_stars, o.cancel_reason, o.fail_reason
      from orders o
      join users s on s.id = o.seller_id left join seller_profiles sp on sp.user_id = s.id
      left join users d on d.id = o.driver_id
      left join zones pz on pz.id = o.pickup_zone_id left join zones dz on dz.id = o.drop_zone_id
      where ${inRange(sql`o.created_at`)} order by o.created_at`);
    const lyd = (v: unknown) => (v === null || v === undefined ? '' : (Number(v) / 1000).toFixed(3));
    const head = ['order', 'placed', 'status', 'seller', 'seller_phone', 'pickup_zone', 'drop_zone', 'vehicle', 'payment', 'fee_payer', 'driver', 'driver_phone', 'delivered', 'minutes', 'goods_lyd', 'delivery_lyd'];
    const moneyHead = ['driver_share_lyd', 'wasly_keeps_lyd', 'cancellation_fee_lyd'];
    const tail = ['rating', 'cancel_reason', 'fail_reason'];
    const cell = (v: unknown) => {
      const s = v === null || v === undefined ? '' : String(v);
      // Quote anything with a separator, and keep spreadsheet formulas from running.
      const safe = /^[=+\-@]/.test(s) && !/^-?\d/.test(s) ? `'${s}` : s;
      return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const lines = rows.map((r) =>
      [
        orderCode(num(r.number)), r.placed, r.status, r.seller, r.seller_phone, r.pickup_zone, r.drop_zone, r.vehicle, r.payment_method, r.fee_payer,
        r.driver, r.driver_phone, r.delivered, r.minutes, lyd(r.goods_amount), lyd(r.delivery),
        ...(withMoney ? [lyd(r.driver_share), lyd(r.wasly_keeps), lyd(r.cancellation_fee)] : []),
        r.rating_stars, r.cancel_reason, r.fail_reason,
      ].map(cell).join(','),
    );
    // A byte-order mark so Excel opens Arabic names correctly.
    return '﻿' + [[...head, ...(withMoney ? moneyHead : []), ...tail].join(','), ...lines].join('\r\n') + '\r\n';
  }
}
