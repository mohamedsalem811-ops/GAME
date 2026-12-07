import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { dispatchSettingsSchema, driverLocationSchema, driverOnlineSchema } from '@wasly/shared';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ZodPipe } from '../common/zod-pipe';
import { DispatchService } from './dispatch.service';

/** The driver app while working: online, location, offers and the current order. */
@Controller('driver')
@UseGuards(AuthGuard)
@Roles('driver')
export class DriverWorkController {
  constructor(private readonly dispatch: DispatchService) {}

  @Get('work')
  async work(@CurrentUser() me: AccessPayload) {
    const [state, offer, job] = await Promise.all([this.dispatch.state(me.sub), this.dispatch.currentOffer(me.sub), this.dispatch.currentJob(me.sub)]);
    return { ...state, offer, job };
  }

  @Put('online')
  online(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(driverOnlineSchema)) body: z.output<typeof driverOnlineSchema>) {
    return this.dispatch.setOnline(me.sub, body.online);
  }

  @Post('location')
  @HttpCode(HttpStatus.NO_CONTENT)
  async location(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(driverLocationSchema)) body: z.output<typeof driverLocationSchema>) {
    await this.dispatch.updateLocation(me.sub, body);
  }

  @Post('offers/:id/accept')
  @HttpCode(HttpStatus.OK)
  accept(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.dispatch.accept(me.sub, id);
  }

  @Post('offers/:id/reject')
  @HttpCode(HttpStatus.NO_CONTENT)
  async reject(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    await this.dispatch.reject(me.sub, id);
  }
}

@Controller('admin/settings/dispatch')
@UseGuards(AuthGuard)
export class AdminDispatchController {
  constructor(private readonly dispatch: DispatchService) {}

  @Get()
  @Roles('super_admin', 'admin', 'dispatcher')
  settings() {
    return this.dispatch.settings();
  }

  @Put()
  @Roles('super_admin')
  update(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(dispatchSettingsSchema)) body: z.output<typeof dispatchSettingsSchema>) {
    return this.dispatch.updateSettings(me.sub, body);
  }
}
