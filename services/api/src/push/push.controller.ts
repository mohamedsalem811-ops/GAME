import { Body, Controller, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { pushTokenSchema, removePushTokenSchema } from '@wasly/shared';
import { AuthGuard, CurrentUser } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ZodPipe } from '../common/zod-pipe';
import { PushService } from './push.service';

/** The apps register the phone for notifications after login, and remove it at sign-out. */
@Controller('push')
@UseGuards(AuthGuard)
export class PushController {
  constructor(private readonly push: PushService) {}

  @Post('token')
  @HttpCode(HttpStatus.NO_CONTENT)
  async register(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(pushTokenSchema)) body: z.output<typeof pushTokenSchema>) {
    await this.push.register(me.sub, body);
  }

  @Post('token/remove')
  @HttpCode(HttpStatus.NO_CONTENT)
  async remove(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(removePushTokenSchema)) body: z.output<typeof removePushTokenSchema>) {
    await this.push.remove(me.sub, body.token);
  }
}
