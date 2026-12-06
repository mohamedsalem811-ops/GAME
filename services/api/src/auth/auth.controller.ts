import { Body, Controller, Get, HttpCode, HttpStatus, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import { refreshSchema, requestOtpSchema, verifyOtpSchema } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { ZodPipe } from '../common/zod-pipe';
import { toPublicUser, UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import { AuthGuard, CurrentUser } from './guards';
import type { AccessPayload } from './tokens.service';

@Controller()
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
  ) {}

  @Post('auth/otp/request')
  @HttpCode(HttpStatus.OK)
  request(@Body(new ZodPipe(requestOtpSchema)) body: z.output<typeof requestOtpSchema>) {
    return this.auth.requestCode(body.phone);
  }

  @Post('auth/otp/verify')
  @HttpCode(HttpStatus.OK)
  verify(@Body(new ZodPipe(verifyOtpSchema)) body: z.output<typeof verifyOtpSchema>) {
    return this.auth.verifyCode(body.phone, body.code, body.app);
  }

  @Post('auth/refresh')
  @HttpCode(HttpStatus.OK)
  refresh(@Body(new ZodPipe(refreshSchema)) body: z.output<typeof refreshSchema>) {
    return this.auth.refresh(body.refreshToken);
  }

  @Post('auth/logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(@Body(new ZodPipe(refreshSchema)) body: z.output<typeof refreshSchema>) {
    await this.auth.logout(body.refreshToken);
  }

  @Get('me')
  @UseGuards(AuthGuard)
  async me(@CurrentUser() auth: AccessPayload) {
    const user = await this.users.findById(auth.sub);
    if (!user) throw new ApiError('unauthorized', HttpStatus.UNAUTHORIZED);
    return toPublicUser(user);
  }
}
