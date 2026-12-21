import { Body, Controller, Inject, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { deletionRequestSchema, privacySettingsSchema } from '@wasly/shared';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ZodPipe } from '../common/zod-pipe';
import { PrivacyService } from './privacy.service';
import { DriversService } from '../drivers/drivers.service';
import { DB, Db } from '../db/database';
import { legalSettings } from './legal';

@Controller()
@UseGuards(AuthGuard)
export class PrivacyController {
  constructor(private readonly privacy: PrivacyService) {}

  /** A seller or driver asks for their account to be deleted. */
  @Post('me/delete-request')
  @Roles('seller', 'driver')
  @HttpCode(200)
  request(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(deletionRequestSchema)) body: z.output<typeof deletionRequestSchema>) {
    return this.privacy.requestDeletion(me.sub, me.role as 'seller' | 'driver', body.reason);
  }

  @Post('admin/people/:id/delete')
  @Roles('super_admin', 'admin')
  @HttpCode(200)
  delete(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.privacy.deleteAccount(me.sub, id);
  }

  @Get('admin/settings/privacy')
  @Roles('super_admin', 'admin')
  settings() {
    return this.privacy.settings();
  }

  @Put('admin/settings/privacy')
  @Roles('super_admin')
  update(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(privacySettingsSchema)) body: z.output<typeof privacySettingsSchema>) {
    return this.privacy.updateSettings(me.sub, body);
  }
}

/** What the public privacy policy page shows: the live retention periods and how to reach the office. */
@Controller('public')
export class PublicPrivacyController {
  constructor(
    private readonly privacy: PrivacyService,
    private readonly drivers: DriversService,
    @Inject(DB) private readonly db: Db,
  ) {}

  @Get('privacy')
  async info() {
    const [settings, office, legal] = await Promise.all([this.privacy.settings(), this.drivers.office(), legalSettings(this.db)]);
    return {
      ...settings,
      office: { address: office.address, hours: office.hours, phone: office.phone || null },
      legal: { compensationCap: legal.compensationCap, recordsYears: legal.recordsYears, termsVersion: legal.termsVersion, clauses: legal.clauses },
    };
  }
}
