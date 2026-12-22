import { Body, Controller, Get, HttpCode, HttpStatus, Inject, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { inviteEnterSchema, inviteReasonSchema, inviteSettingsSchema } from '@wasly/shared';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { ZodPipe } from '../common/zod-pipe';
import { InvitesService } from './invites.service';

/** The invite screen in both apps. */
@Controller('invites')
@UseGuards(AuthGuard)
@Roles('seller', 'driver')
export class InvitesController {
  constructor(
    private readonly invites: InvitesService,
    @Inject(KV_STORE) private readonly kv: KvStore,
  ) {}

  @Get('me')
  mine(@CurrentUser() me: AccessPayload) {
    return this.invites.mine(me.sub);
  }

  @Post('code')
  @HttpCode(200)
  async enter(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(inviteEnterSchema)) body: z.output<typeof inviteEnterSchema>) {
    // Guessing codes gets nowhere.
    if ((await this.kv.incr(`invite:try:${me.sub}`, 3600)) > 10) throw new ApiError('too_many_requests', HttpStatus.TOO_MANY_REQUESTS);
    await this.invites.enter(me.sub, body.code);
    return this.invites.mine(me.sub);
  }
}

/** The page behind an invite link: the inviter's shop or first name, and today's reward. */
@Controller('public/invite')
export class PublicInvitesController {
  constructor(private readonly invites: InvitesService) {}

  @Get(':code')
  get(@Param('code') code: string) {
    return this.invites.publicInvite(code);
  }
}

@Controller('admin')
@UseGuards(AuthGuard)
export class AdminInvitesController {
  constructor(private readonly invites: InvitesService) {}

  @Get('settings/invites')
  @Roles('super_admin', 'admin')
  settings() {
    return this.invites.settings();
  }

  @Put('settings/invites')
  @Roles('super_admin')
  update(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(inviteSettingsSchema)) body: z.output<typeof inviteSettingsSchema>) {
    return this.invites.updateSettings(me.sub, body);
  }

  @Get('reports/invites')
  @Roles('super_admin', 'admin', 'finance')
  report() {
    return this.invites.report();
  }

  /** The office enters a friend's code for a new shop or driver. */
  @Post('people/:id/invite')
  @HttpCode(204)
  @Roles('super_admin', 'admin')
  async enter(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(inviteEnterSchema)) body: z.output<typeof inviteEnterSchema>) {
    await this.invites.enter(id, body.code, me.sub);
  }

  @Post('invites/:id/hold')
  @HttpCode(200)
  @Roles('super_admin', 'admin')
  async hold(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(inviteReasonSchema)) body: z.output<typeof inviteReasonSchema>) {
    await this.invites.stop(me.sub, id, 'held', body.reason);
    return this.invites.report();
  }

  @Post('invites/:id/cancel')
  @HttpCode(200)
  @Roles('super_admin', 'admin')
  async cancel(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string, @Body(new ZodPipe(inviteReasonSchema)) body: z.output<typeof inviteReasonSchema>) {
    await this.invites.stop(me.sub, id, 'cancelled', body.reason);
    return this.invites.report();
  }

  @Post('invites/:id/release')
  @HttpCode(200)
  @Roles('super_admin', 'admin')
  async release(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    await this.invites.release(me.sub, id);
    return this.invites.report();
  }
}
