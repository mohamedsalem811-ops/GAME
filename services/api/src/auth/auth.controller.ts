import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Ip, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { z } from 'zod';
import {
  CLIENT_APPS,
  deviceKeyCreateSchema,
  deviceLoginSchema,
  passwordLoginSchema,
  refreshSchema,
  requestOtpSchema,
  setPasswordSchema,
  verifyOtpSchema,
} from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { ZodPipe } from '../common/zod-pipe';
import { toPublicUser, UsersService } from '../users/users.service';
import { AuthService } from './auth.service';
import { PasskeyService } from './passkey.service';
import { SignInService } from './sign-in.service';
import { AuthGuard, CurrentUser } from './guards';
import type { AccessPayload } from './tokens.service';

/** What the browser sends back; the passkey library checks every field. */
const webauthnResponse = z.object({ id: z.string().min(1).max(1024), rawId: z.string(), type: z.literal('public-key'), response: z.record(z.string(), z.unknown()) }).passthrough();
const passkeyRegisterSchema = z.object({ response: webauthnResponse, label: z.string().trim().min(1).max(60) });
const passkeyLoginSchema = z.object({ challengeId: z.string().uuid(), response: webauthnResponse, app: z.enum(CLIENT_APPS) });

@Controller()
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
    private readonly signIn: SignInService,
    private readonly passkeys: PasskeyService,
  ) {}

  @Post('auth/login')
  @HttpCode(HttpStatus.OK)
  login(@Body(new ZodPipe(passwordLoginSchema)) body: z.output<typeof passwordLoginSchema>, @Ip() ip: string) {
    return this.auth.loginWithPassword(body.phone, body.password, body.app, ip);
  }

  @Post('auth/password')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard)
  setPassword(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(setPasswordSchema)) body: z.output<typeof setPasswordSchema>, @Ip() ip: string) {
    return this.auth.setPassword(me.sub, body.password, body.currentPassword, !!me.reset, ip);
  }

  @Get('auth/methods')
  @UseGuards(AuthGuard)
  methods(@CurrentUser() me: AccessPayload) {
    return this.signIn.methods(me.sub);
  }

  /* Face ID / fingerprint on a phone */

  @Post('auth/device')
  @UseGuards(AuthGuard)
  addDevice(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(deviceKeyCreateSchema)) body: z.output<typeof deviceKeyCreateSchema>) {
    return this.signIn.createDeviceKey(me.sub, body.label);
  }

  @Post('auth/device/login')
  @HttpCode(HttpStatus.OK)
  deviceLogin(@Body(new ZodPipe(deviceLoginSchema)) body: z.output<typeof deviceLoginSchema>) {
    return this.auth.deviceLogin(body.deviceId, body.secret, body.app);
  }

  @Delete('auth/device/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(AuthGuard)
  async removeDevice(@CurrentUser() me: AccessPayload, @Param('id', ParseUUIDPipe) id: string) {
    await this.signIn.removeDeviceKey(me.sub, id);
  }

  /* Passkeys for the dashboard */

  @Post('auth/passkey/register/options')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AuthGuard)
  async passkeyRegisterOptions(@CurrentUser() me: AccessPayload) {
    const user = await this.users.findById(me.sub);
    if (!user) throw new ApiError('unauthorized', HttpStatus.UNAUTHORIZED);
    return this.passkeys.registrationOptions(user);
  }

  @Post('auth/passkey/register')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(AuthGuard)
  async passkeyRegister(@CurrentUser() me: AccessPayload, @Body(new ZodPipe(passkeyRegisterSchema)) body: z.output<typeof passkeyRegisterSchema>) {
    const user = await this.users.findById(me.sub);
    if (!user) throw new ApiError('unauthorized', HttpStatus.UNAUTHORIZED);
    await this.passkeys.register(user, body.response as never, body.label);
  }

  @Post('auth/passkey/login/options')
  @HttpCode(HttpStatus.OK)
  passkeyLoginOptions() {
    return this.passkeys.loginOptions();
  }

  @Post('auth/passkey/login')
  @HttpCode(HttpStatus.OK)
  passkeyLogin(@Body(new ZodPipe(passkeyLoginSchema)) body: z.output<typeof passkeyLoginSchema>) {
    return this.auth.passkeyLogin(body.challengeId, body.response as never, body.app);
  }

  @Delete('auth/passkey/:id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(AuthGuard)
  async removePasskey(@CurrentUser() me: AccessPayload, @Param('id') id: string) {
    await this.passkeys.remove(me.sub, id);
  }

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
    return toPublicUser(user, !!auth.reset);
  }
}
