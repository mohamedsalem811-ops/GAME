import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, gte, inArray } from 'drizzle-orm';
import type { z } from 'zod';
import {
  DEFAULT_WEBSITE_SETTINGS,
  LeadStatus,
  LeadView,
  leadSchema,
  leadUpdateSchema,
  lookupPrice,
  SiteInfo,
  SitePrice,
  trackLookupSchema,
  VehicleType,
  inviteCodeSchema,
  WebsiteSettings,
  websiteSettingsSchema,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { DB, Db } from '../db/database';
import { appSettings, auditLog, leads, orders, sellerProfiles, users } from '../db/schema';
import { PricingService } from '../pricing/pricing.service';
import { DriversService } from '../drivers/drivers.service';

const KEY = 'website';
const LEAD_VIEW = (r: typeof leads.$inferSelect): LeadView => ({
  id: r.id,
  kind: r.kind,
  name: r.name,
  phone: r.phone,
  extra: r.extra,
  status: r.status,
  note: r.note,
  createdAt: r.createdAt.toISOString(),
  handledAt: r.handledAt?.toISOString() ?? null,
});

/** The public website: what it shows, the price checker, "call me" requests and the lost-link lookup. */
@Injectable()
export class WebsiteService {
  constructor(
    @Inject(DB) private readonly db: Db,
    private readonly pricing: PricingService,
    private readonly drivers: DriversService,
  ) {}

  async settings(): Promise<WebsiteSettings> {
    const row = await this.db.query.appSettings.findFirst({ where: eq(appSettings.key, KEY) });
    const parsed = websiteSettingsSchema.safeParse({ ...DEFAULT_WEBSITE_SETTINGS, ...((row?.value as object) ?? {}) });
    return parsed.success ? parsed.data : DEFAULT_WEBSITE_SETTINGS;
  }

  async updateSettings(actorId: string, value: WebsiteSettings) {
    await this.db.transaction(async (tx) => {
      await tx
        .insert(appSettings)
        .values({ key: KEY, value, updatedBy: actorId })
        .onConflictDoUpdate({ target: appSettings.key, set: { value, updatedBy: actorId, updatedAt: new Date() } });
      await tx.insert(auditLog).values({ actorId, action: 'settings.website', data: value });
    });
    return value;
  }

  async site(): Promise<SiteInfo> {
    const [{ showPrices, ...settings }, office, ctx] = await Promise.all([this.settings(), this.drivers.office(), this.pricing.context()]);
    // Only zones that have at least one price, so the checker never offers a dead end.
    const priced = new Set(ctx.table.flatMap((e) => [e.fromZoneId, e.toZoneId]));
    return {
      settings,
      showPrices,
      office: { address: office.address, hours: office.hours, mapUrl: office.mapUrl || null },
      zones: showPrices ? ctx.zones.filter((z) => z.active && priced.has(z.id)).map((z) => ({ id: z.id, nameAr: z.nameAr, nameEn: z.nameEn })) : [],
    };
  }

  async price(from: string, to: string, vehicle: VehicleType): Promise<SitePrice> {
    if (!(await this.settings()).showPrices) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    const ctx = await this.pricing.context();
    const active = new Set(ctx.zones.filter((z) => z.active).map((z) => z.id));
    if (!active.has(from) || !active.has(to)) return { vehicle, price: null };
    return { vehicle, price: lookupPrice(ctx.table, from, to, vehicle) };
  }

  /** A second request from the same number while the first is still new updates it. */
  async lead(input: z.output<typeof leadSchema>) {
    if (input.website) return { ok: true };
    const since = new Date(Date.now() - 7 * 86_400_000);
    const open = await this.db.query.leads.findFirst({
      where: and(eq(leads.phone, input.phone), eq(leads.kind, input.kind), eq(leads.status, 'new'), gte(leads.createdAt, since)),
    });
    const inviteCode = await this.inviteCode(input.inviteCode);
    if (open) await this.db.update(leads).set({ name: input.name, extra: input.extra, ...(inviteCode ? { inviteCode } : {}) }).where(eq(leads.id, open.id));
    else await this.db.insert(leads).values({ kind: input.kind, name: input.name, phone: input.phone, extra: input.extra, inviteCode });
    return { ok: true };
  }

  /** The code as we store it, or null when nobody has it. */
  private async inviteCode(raw?: string): Promise<string | null> {
    const code = inviteCodeSchema.safeParse(raw ?? '');
    if (!code.success) return null;
    const [u] = await this.db.select({ id: users.id }).from(users).where(eq(users.inviteCode, code.data));
    return u ? code.data : null;
  }

  async leadsList(status?: LeadStatus) {
    const rows = await this.db
      .select({ l: leads, inviter: users.name, shop: sellerProfiles.shopName })
      .from(leads)
      .leftJoin(users, eq(users.inviteCode, leads.inviteCode))
      .leftJoin(sellerProfiles, eq(sellerProfiles.userId, users.id))
      .where(status ? eq(leads.status, status) : inArray(leads.status, ['new', 'called', 'joined', 'not_interested']))
      .orderBy(desc(leads.createdAt))
      .limit(300);
    return rows.map((r) => ({ ...LEAD_VIEW(r.l), invitedBy: r.l.inviteCode ? { name: r.shop ?? r.inviter, code: r.l.inviteCode } : null }));
  }

  async newLeads() {
    const rows = await this.db.select({ id: leads.id }).from(leads).where(eq(leads.status, 'new'));
    return { new: rows.length };
  }

  async updateLead(actorId: string, id: string, input: z.output<typeof leadUpdateSchema>) {
    const [r] = await this.db
      .update(leads)
      .set({ status: input.status, note: input.note ?? null, handledAt: new Date(), handledBy: actorId })
      .where(eq(leads.id, id))
      .returning();
    if (!r) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    await this.db.insert(auditLog).values({ actorId, action: 'lead.update', targetId: id, data: input });
    return LEAD_VIEW(r);
  }

  /**
   * The order number and the recipient's phone, both right, open the order's page: tracking once
   * the pin is in, otherwise the pin page. Recent orders only; the rate limit keeps guessing slow.
   */
  async lookup(input: z.output<typeof trackLookupSchema>) {
    const o = await this.db.query.orders.findFirst({ where: eq(orders.number, input.code) });
    const recent = o && o.createdAt.getTime() > Date.now() - 30 * 86_400_000;
    if (!o || !recent || o.recipientPhone !== input.phone) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    if (o.trackToken && o.status !== 'awaiting_location') return { path: `/t/${o.trackToken}` };
    if (o.locationToken) return { path: `/p/${o.locationToken}` };
    throw new ApiError('not_found', HttpStatus.NOT_FOUND);
  }
}
