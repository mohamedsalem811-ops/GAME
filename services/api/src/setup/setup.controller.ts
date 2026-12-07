import { Body, Controller, Get, Param, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { SETUP_ITEMS } from '@wasly/shared';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { ZodPipe } from '../common/zod-pipe';
import { SetupService } from './setup.service';

const keySchema = z.enum(SETUP_ITEMS);
const markSchema = z.object({ done: z.boolean() });

@Controller('admin/setup')
@UseGuards(AuthGuard)
export class SetupController {
  constructor(private readonly setup: SetupService) {}

  @Get()
  @Roles('super_admin')
  status() {
    return this.setup.status();
  }

  @Put(':key')
  @Roles('super_admin')
  mark(
    @CurrentUser() me: AccessPayload,
    @Param('key', new ZodPipe(keySchema)) key: z.output<typeof keySchema>,
    @Body(new ZodPipe(markSchema)) body: z.output<typeof markSchema>,
  ) {
    return this.setup.mark(me.sub, key, body.done);
  }
}
