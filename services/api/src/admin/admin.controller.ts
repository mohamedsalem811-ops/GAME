import { Body, Controller, Get, HttpCode, Inject, Param, ParseUUIDPipe, Post, Put, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { passwordSchema, phoneSchema, STAFF_ROLES, storeReviewSchema } from '@wasly/shared';
import { KV_STORE, KvStore } from '../common/kv-store';
import { ZodPipe } from '../common/zod-pipe';
import { LoginSmsService } from '../auth/login-sms.service';
import { SignInService } from '../auth/sign-in.service';
import { AuthGuard, CurrentUser, Roles } from '../auth/guards';
import type { AccessPayload } from '../auth/tokens.service';
import { DEV_SMS_LOG_KEY } from '../sms/sms-sender';
import { toPublicUser, UsersService } from '../users/users.service';

const upsertStaffSchema = z.object({
  phone: phoneSchema,
  role: z.enum(STAFF_ROLES),
  name: z.string().trim().min(1).max(80).optional(),
});

const temporaryPasswordSchema = z.object({ password: passwordSchema });

const loginSmsSchema = z.object({ enabled: z.boolean() });

@Controller('admin')
@UseGuards(AuthGuard)
export class AdminController {
  constructor(
    private readonly users: UsersService,
    @Inject(KV_STORE) private readonly kv: KvStore,
    private readonly loginSms: LoginSmsService,
    private readonly signIn: SignInService,
  ) {}

  /**
   * A temporary password for a staff member, driver or seller. They sign in with it once
   * and must choose their own. Only the super admin; never another super admin.
   */
  @Post('users/:id/temporary-password')
  @HttpCode(200)
  @Roles('super_admin')
  async temporaryPassword(
    @CurrentUser() actor: AccessPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodPipe(temporaryPasswordSchema)) body: z.output<typeof temporaryPasswordSchema>,
  ) {
    return toPublicUser(await this.signIn.setTemporaryPassword(actor.sub, id, body.password));
  }

  @Get('staff')
  @Roles('super_admin', 'admin')
  async listStaff() {
    return (await this.users.listStaff()).map((u) => toPublicUser(u));
  }

  @Post('staff')
  @Roles('super_admin')
  async upsertStaff(
    @CurrentUser() actor: AccessPayload,
    @Body(new ZodPipe(upsertStaffSchema)) body: z.output<typeof upsertStaffSchema>,
  ) {
    return toPublicUser(await this.users.upsertStaff(actor.sub, body.phone, body.role, body.name));
  }

  @Post('staff/:id/suspend')
  @HttpCode(200)
  @Roles('super_admin')
  async suspendStaff(@CurrentUser() actor: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return toPublicUser(await this.users.setStaffStatus(actor.sub, id, true));
  }

  @Post('staff/:id/activate')
  @HttpCode(200)
  @Roles('super_admin')
  async activateStaff(@CurrentUser() actor: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    return toPublicUser(await this.users.setStaffStatus(actor.sub, id, false));
  }

  /** Whether login codes go out by SMS. Only the super admin sees or changes it. */
  @Get('settings/login-sms')
  @Roles('super_admin')
  loginSmsSettings() {
    return this.loginSms.settings();
  }

  @Put('settings/login-sms')
  @Roles('super_admin')
  updateLoginSms(
    @CurrentUser() actor: AccessPayload,
    @Body(new ZodPipe(loginSmsSchema)) body: z.output<typeof loginSmsSchema>,
  ) {
    return this.loginSms.update(actor.sub, body);
  }

  /** Store review access: reviewer phones that log in with a fixed code until a date. */
  @Get('settings/store-review')
  @Roles('super_admin')
  storeReview() {
    return this.loginSms.storeReview();
  }

  @Put('settings/store-review')
  @Roles('super_admin')
  updateStoreReview(@CurrentUser() actor: AccessPayload, @Body(new ZodPipe(storeReviewSchema)) body: z.output<typeof storeReviewSchema>) {
    return this.loginSms.updateStoreReview(actor.sub, body);
  }

  /**
   * Login codes that were not sent by SMS: from the test sender, or while the
   * super admin has SMS turned off. Codes from the real SMS gateway never land here.
   */
  @Get('dev/sms-log')
  @Roles('super_admin')
  async smsLog() {
    return (await this.kv.list(DEV_SMS_LOG_KEY)).map((entry) => JSON.parse(entry));
  }
}
