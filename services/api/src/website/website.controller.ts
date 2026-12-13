import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { LEAD_STATUSES, leadSchema, leadUpdateSchema, trackLookupSchema, VEHICLE_TYPES, websiteSettingsSchema } from '@wasly/shared';
import { ZodPipe } from '../common/zod-pipe';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { WebsiteService } from './website.service';

const priceQuery = z.object({ from: z.string().uuid(), to: z.string().uuid(), vehicle: z.enum(VEHICLE_TYPES) });
const leadsQuery = z.object({ status: z.enum(LEAD_STATUSES).optional() });

/** The public website at wasl.com.ly. Leads and lookups have their own, tighter rate limits. */
@Controller('public/site')
export class PublicSiteController {
  constructor(private readonly site: WebsiteService) {}

  @Get()
  info() {
    return this.site.site();
  }

  @Get('price')
  price(@Query(new ZodPipe(priceQuery)) q: z.output<typeof priceQuery>) {
    return this.site.price(q.from, q.to, q.vehicle);
  }

  @Post('leads')
  @HttpCode(200)
  lead(@Body(new ZodPipe(leadSchema)) body: z.output<typeof leadSchema>) {
    return this.site.lead(body);
  }

  @Post('lookup')
  @HttpCode(200)
  lookup(@Body(new ZodPipe(trackLookupSchema)) body: z.output<typeof trackLookupSchema>) {
    return this.site.lookup(body);
  }
}

const LEAD_ROLES = ['super_admin', 'admin', 'support'] as const;

@Controller('admin')
@UseGuards(AuthGuard)
export class AdminWebsiteController {
  constructor(private readonly site: WebsiteService) {}

  @Get('settings/website')
  @Roles('super_admin', 'admin')
  settings() {
    return this.site.settings();
  }

  @Put('settings/website')
  @Roles('super_admin')
  update(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(websiteSettingsSchema)) body: z.output<typeof websiteSettingsSchema>) {
    return this.site.updateSettings(me.sub, body);
  }

  @Get('leads')
  @Roles(...LEAD_ROLES)
  leads(@Query(new ZodPipe(leadsQuery)) q: z.output<typeof leadsQuery>) {
    return this.site.leadsList(q.status);
  }

  @Get('leads/count')
  @Roles(...LEAD_ROLES)
  count() {
    return this.site.newLeads();
  }

  @Patch('leads/:id')
  @Roles(...LEAD_ROLES)
  updateLead(
    @CurrentUser() me: AccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(leadUpdateSchema)) body: z.output<typeof leadUpdateSchema>,
  ) {
    return this.site.updateLead(me.sub, id, body);
  }
}
