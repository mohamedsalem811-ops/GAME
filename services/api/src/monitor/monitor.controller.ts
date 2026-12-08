import { Body, Controller, Get, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { monitorSettingsSchema } from '@wasly/shared';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ZodPipe } from '../common/zod-pipe';
import { MonitorService } from './monitor.service';

/** The system watch: managers see it, the super admin sets when it alerts. */
@Controller('admin/monitor')
@UseGuards(AuthGuard)
export class MonitorController {
  constructor(private readonly monitor: MonitorService) {}

  @Get()
  @Roles('super_admin', 'admin')
  view() {
    return this.monitor.view();
  }

  @Put('settings')
  @Roles('super_admin')
  update(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(monitorSettingsSchema)) body: z.output<typeof monitorSettingsSchema>) {
    return this.monitor.updateSettings(me.sub, body);
  }
}
