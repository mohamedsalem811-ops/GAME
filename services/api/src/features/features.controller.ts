import { Body, Controller, Get, HttpStatus, Put, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { featureSettingsSchema, phoneSchema } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ZodPipe } from '../common/zod-pipe';
import { FeaturesService } from './features.service';

/** The "New features" card in Settings: managers read it, the super admin changes it. */
@Controller('admin/settings/features')
@UseGuards(AuthGuard)
export class AdminFeaturesController {
  constructor(private readonly features: FeaturesService) {}

  @Get()
  @Roles('super_admin', 'admin')
  view() {
    return this.features.view();
  }

  /** A shop or driver by phone, to put on a "chosen" list. */
  @Get('person')
  @Roles('super_admin')
  async person(@Query(new ZodPipe(z.object({ phone: phoneSchema }))) q: { phone: string }) {
    const person = await this.features.person(q.phone);
    if (!person) throw new ApiError('not_found', HttpStatus.NOT_FOUND);
    return person;
  }

  @Put()
  @Roles('super_admin')
  async update(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(featureSettingsSchema)) body: z.output<typeof featureSettingsSchema>) {
    await this.features.update(me.sub, body);
    return this.features.view();
  }
}
