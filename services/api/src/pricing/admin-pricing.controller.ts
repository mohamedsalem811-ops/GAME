import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { and, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import {
  HANDLING_OPTIONS,
  normalizeLibyanPhone,
  PARCEL_SIZES,
  PAYMENT_METHODS,
  FEE_PAYERS,
  loadDraftSchema,
  PriceChange,
  priceChangeSchema,
  pricingSettingsUpdateSchema,
  priceUpdatesSchema,
  sellerDealUpdateSchema,
  simulateSchema,
  zoneSchema,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { ZodPipe } from '../common/zod-pipe';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { DB, Db } from '../db/database';
import { auditLog, orders, sellerProfiles, users } from '../db/schema';
import { listQuerySchema } from '../orders/seller.controller';
import { OrdersService } from '../orders/orders.service';
import { PricingService, zoneSummary } from './pricing.service';
import { ChatService } from '../orders/chat.service';

const simulateBodySchema = simulateSchema.extend({
  size: z.enum(PARCEL_SIZES).default('shoebox'),
  weightKg: z.number().min(0).max(5000).default(0),
  pieces: z.number().int().min(1).max(500).default(1),
  paymentMethod: z.enum(PAYMENT_METHODS).default('cash'),
  feePayer: z.enum(FEE_PAYERS).default('recipient'),
  goodsAmount: z.number().int().min(0).default(0),
});

const adminListSchema = listQuerySchema.extend({ q: z.string().trim().max(80).optional(), handling: z.enum(HANDLING_OPTIONS).optional() });

@Controller('admin')
@UseGuards(AuthGuard)
export class AdminPricingController {
  constructor(
    private readonly pricing: PricingService,
    private readonly orders: OrdersService,
    private readonly chat: ChatService,
    @Inject(DB) private readonly db: Db,
  ) {}

  /* ---- Zones and prices: admins and the super admin ---- */

  @Get('zones')
  @Roles('super_admin', 'admin', 'dispatcher', 'support', 'finance')
  async zones() {
    return (await this.pricing.context()).zones;
  }

  @Post('zones')
  @Roles('super_admin', 'admin')
  createZone(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(zoneSchema)) body: z.output<typeof zoneSchema>) {
    return this.pricing.createZone(me.sub, body);
  }

  @Patch('zones/:id')
  @Roles('super_admin', 'admin')
  updateZone(
    @CurrentUser() me: AccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(zoneSchema.partial())) body: Partial<z.output<typeof zoneSchema>>,
  ) {
    return this.pricing.updateZone(me.sub, id, body);
  }

  @Delete('zones/:id')
  @Roles('super_admin', 'admin')
  deleteZone(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.pricing.deleteZone(me.sub, id);
  }

  @Post('zones/load-draft')
  @Roles('super_admin')
  async loadDraft(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(loadDraftSchema)) body: z.output<typeof loadDraftSchema>) {
    return { zones: await this.pricing.loadDraft(me.sub, body.replace) };
  }

  @Get('prices')
  @Roles('super_admin', 'admin', 'dispatcher', 'support', 'finance')
  async prices() {
    return (await this.pricing.context()).table.map(({ fromZoneId, toZoneId, vehicle, price }) => ({ fromZoneId, toZoneId, vehicle, price }));
  }

  @Put('prices')
  @Roles('super_admin', 'admin')
  async updatePrices(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(priceUpdatesSchema)) body: z.output<typeof priceUpdatesSchema>) {
    await this.pricing.updatePrices(me.sub, body.entries);
    return { updated: body.entries.length };
  }

  /** The rule last used to fill the table, for the dashboard's form. */
  @Get('prices/rule')
  @Roles('super_admin', 'admin', 'dispatcher', 'support', 'finance')
  priceRule() {
    return this.pricing.priceRule();
  }

  /** Change many prices at once: refill from a rule, or raise or lower by a percent. */
  @Post('prices/change')
  @HttpCode(200)
  @Roles('super_admin', 'admin')
  changePrices(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(priceChangeSchema)) body: PriceChange) {
    return this.pricing.changePrices(me.sub, body);
  }

  /** Drop two pins and see the price for each vehicle. */
  @Post('simulate')
  @HttpCode(200)
  @Roles('super_admin', 'admin', 'dispatcher', 'support', 'finance')
  async simulate(@Body(new ZodPipe(simulateBodySchema)) body: z.output<typeof simulateBodySchema>) {
    const ctx = await this.pricing.context();
    const pickupZone = this.pricing.zoneAt(ctx, body.pickup);
    const dropZone = this.pricing.zoneAt(ctx, body.drop);
    if (!pickupZone || !dropZone) {
      return { pickupZone: zoneSummary(pickupZone), dropZone: zoneSummary(dropZone), suggested: null, vehicles: [] };
    }
    const result = this.pricing.quoteAll(ctx, { ...body, pickupZoneId: pickupZone.id, dropZoneId: dropZone.id });
    return { pickupZone: zoneSummary(pickupZone), dropZone: zoneSummary(dropZone), ...result };
  }

  /* ---- Settings: everyone on staff reads, the super admin changes ---- */

  @Get('settings/pricing')
  @Roles('super_admin', 'admin', 'dispatcher', 'support', 'finance')
  settings() {
    return this.pricing.settings();
  }

  @Put('settings/pricing')
  @Roles('super_admin')
  updateSettings(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(pricingSettingsUpdateSchema)) body: z.output<typeof pricingSettingsUpdateSchema>) {
    return this.pricing.updateSettings(me.sub, body);
  }

  /* ---- Sellers' special prices ---- */

  @Put('sellers/:id/deal')
  @Roles('super_admin', 'admin')
  async setDeal(
    @CurrentUser() me: AccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(sellerDealUpdateSchema)) body: z.output<typeof sellerDealUpdateSchema>,
  ) {
    const [row] = await this.db
      .update(sellerProfiles)
      .set({ deal: body.deal, updatedAt: new Date() })
      .where(eq(sellerProfiles.userId, id))
      .returning();
    if (!row) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    await this.db.insert(auditLog).values({ actorId: me.sub, action: 'seller.deal', targetId: id, data: body.deal });
    return { deal: row.deal };
  }

  /* ---- Orders ---- */

  @Get('orders')
  @Roles('super_admin', 'admin', 'dispatcher', 'support', 'finance')
  async listOrders(@Query(new ZodPipe(adminListSchema)) q: z.output<typeof adminListSchema>) {
    let where = q.status?.length ? inArray(orders.status, q.status) : undefined;
    if (q.handling) {
      const has = sql`${q.handling} = ANY(${orders.handling})`;
      where = where ? and(where, has) : has;
    }
    if (q.q) {
      const phone = normalizeLibyanPhone(q.q);
      const number = Number(q.q.replace(/^WS-?/i, ''));
      const search = or(
        phone ? eq(orders.recipientPhone, phone) : undefined,
        Number.isInteger(number) && number > 0 ? eq(orders.number, number) : undefined,
        ilike(orders.recipientName, `%${q.q.replace(/[%_]/g, '')}%`),
      );
      where = where ? and(where, search) : search;
    }
    const result = await this.orders.list(where, { limit: q.limit, before: q.before });
    const sellerIds = [...new Set(result.orders.map((o) => o.sellerId))];
    const sellers = sellerIds.length
      ? await this.db
          .select({ id: users.id, name: users.name, phone: users.phone, shopName: sellerProfiles.shopName })
          .from(users)
          .leftJoin(sellerProfiles, eq(sellerProfiles.userId, users.id))
          .where(inArray(users.id, sellerIds))
      : [];
    const byId = new Map(sellers.map((s) => [s.id, s]));
    return { ...result, orders: result.orders.map((o) => ({ ...o, seller: byId.get(o.sellerId) ?? null })) };
  }

  @Get('orders/:id')
  @Roles('super_admin', 'admin', 'dispatcher', 'support', 'finance')
  async order(@Param('id', ParseUUIDPipe) id: string) {
    const order = await this.orders.get(id);
    const [seller] = await this.db
      .select({ name: users.name, phone: users.phone, shopName: sellerProfiles.shopName })
      .from(users)
      .leftJoin(sellerProfiles, eq(sellerProfiles.userId, users.id))
      .where(eq(users.id, order.sellerId));
    return { ...order, seller: seller ?? null, hasCode: !!order.deliveryCode };
  }

  /** Both of the order's conversations, for support. */
  @Get('orders/:id/chat')
  @Roles('super_admin', 'admin', 'dispatcher', 'support')
  orderChat(@Param('id', ParseUUIDPipe) id: string) {
    return this.chat.forStaff(id);
  }
}
