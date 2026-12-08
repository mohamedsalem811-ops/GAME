import { Body, Controller, Get, Put, Query, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { pilotSettingsSchema } from '@wasly/shared';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ZodPipe } from '../common/zod-pipe';
import { PilotService } from './pilot.service';

const weeksSchema = z.coerce.number().int().min(1).max(26).default(8);

/** The pilot scorecard: managers read it, the super admin sets the targets. */
@Controller('admin/pilot')
@UseGuards(AuthGuard)
export class PilotController {
  constructor(private readonly pilot: PilotService) {}

  @Get()
  @Roles('super_admin', 'admin')
  view(@Query('weeks', new ZodPipe(weeksSchema)) weeks: number) {
    return this.pilot.view(weeks);
  }

  @Put('settings')
  @Roles('super_admin')
  update(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(pilotSettingsSchema)) body: z.output<typeof pilotSettingsSchema>) {
    return this.pilot.updateSettings(me.sub, body);
  }
}
