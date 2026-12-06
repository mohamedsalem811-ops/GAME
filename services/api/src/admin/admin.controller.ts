import { Body, Controller, Get, HttpStatus, Inject, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { phoneSchema, STAFF_ROLES } from '@wasly/shared';
import { APP_CONFIG, AppConfig } from '../config';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { ZodPipe } from '../common/zod-pipe';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { DEV_SMS_LOG_KEY } from '../sms/sms-sender';
import { toPublicUser, UsersService } from '../users/users.service';

const upsertStaffSchema = z.object({
  phone: phoneSchema,
  role: z.enum(STAFF_ROLES),
  name: z.string().trim().min(1).max(80).optional(),
});

@Controller('admin')
@UseGuards(AuthGuard)
export class AdminController {
  constructor(
    private readonly users: UsersService,
    @Inject(KV_STORE) private readonly kv: KvStore,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  @Get('staff')
  @Roles('super_admin', 'admin')
  async listStaff() {
    return (await this.users.listStaff()).map(toPublicUser);
  }

  @Post('staff')
  @Roles('super_admin')
  async upsertStaff(
    @CurrentUser() actor: AccessPayload,
    @Body(new ZodPipe(upsertStaffSchema)) body: z.output<typeof upsertStaffSchema>,
  ) {
    return toPublicUser(await this.users.upsertStaff(actor.sub, body.phone, body.role, body.name));
  }

  /** Test server only: login codes sent by the test SMS sender. */
  @Get('dev/sms-log')
  @Roles('super_admin')
  async smsLog() {
    if (this.config.SMS_PROVIDER !== 'console' || this.config.NODE_ENV === 'production') {
      throw new ApiError('not_allowed_in_app', HttpStatus.NOT_FOUND);
    }
    return (await this.kv.list(DEV_SMS_LOG_KEY)).map((entry) => JSON.parse(entry));
  }
}
