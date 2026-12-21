import { HttpStatus, Injectable } from '@nestjs/common';
import { AuthTokens, ClientApp, roleAllowedInApp } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { toPublicUser, UsersService } from '../users/users.service';
import { OtpService } from './otp.service';
import { TokensService } from './tokens.service';
import { SignInService } from './sign-in.service';
import { PasskeyService } from './passkey.service';
import type { UserRow } from '../db/schema';

@Injectable()
export class AuthService {
  constructor(
    private readonly otp: OtpService,
    private readonly users: UsersService,
    private readonly tokens: TokensService,
    private readonly signIn: SignInService,
    private readonly passkeys: PasskeyService,
  ) {}

  requestCode(phone: string) {
    // Same answer whether or not the number has an account, so numbers cannot be probed.
    return this.otp.request(phone);
  }

  async verifyCode(phone: string, code: string, app: ClientApp): Promise<AuthTokens> {
    await this.otp.verify(phone, code);
    let user = await this.users.findByPhone(phone);
    if (!user) {
      if (app === 'admin') throw new ApiError('not_allowed_in_app', HttpStatus.FORBIDDEN);
      user = await this.users.createSelfSignup(phone, app);
    }
    // A code for an account that has a password is the "forgot my password" way in: only this
    // session must choose a new one. Face ID on the person's other phones keeps working.
    return this.issueFor(user, app, !!user.passwordHash);
  }

  async loginWithPassword(phone: string, password: string, app: ClientApp, ip = ''): Promise<AuthTokens> {
    return this.issueFor(await this.signIn.checkPassword(phone, password, ip), app);
  }

  /** Sets the person's password, ends their other sessions, and gives this one fresh tokens. */
  async setPassword(userId: string, password: string, currentPassword?: string, reset = false, ip = ''): Promise<AuthTokens> {
    const user = await this.signIn.setOwnPassword(userId, password, currentPassword, reset, ip);
    const tokens = await this.tokens.issue(user);
    return { ...tokens, user: toPublicUser(user) };
  }

  async deviceLogin(deviceId: string, secret: string, app: ClientApp): Promise<AuthTokens> {
    return this.issueFor(await this.signIn.deviceLogin(deviceId, secret), app);
  }

  async passkeyLogin(challengeId: string, response: Parameters<PasskeyService['login']>[1], app: ClientApp): Promise<AuthTokens> {
    return this.issueFor(await this.passkeys.login(challengeId, response), app);
  }

  async refresh(refreshToken: string): Promise<AuthTokens> {
    const { userId, reset } = await this.tokens.consumeRefresh(refreshToken);
    const user = await this.users.findById(userId);
    if (!user) throw new ApiError('unauthorized', HttpStatus.UNAUTHORIZED);
    if (isLockedOut(user)) throw new ApiError('account_suspended', HttpStatus.FORBIDDEN);
    const tokens = await this.tokens.issue(user, reset);
    return { ...tokens, user: toPublicUser(user, reset) };
  }

  logout(refreshToken: string) {
    return this.tokens.revoke(refreshToken);
  }

  private async issueFor(user: UserRow, app: ClientApp, reset = false): Promise<AuthTokens> {
    if (!roleAllowedInApp(user.role, app)) throw new ApiError('not_allowed_in_app', HttpStatus.FORBIDDEN);
    if (isLockedOut(user)) throw new ApiError('account_suspended', HttpStatus.FORBIDDEN);
    const tokens = await this.tokens.issue(user, reset);
    return { ...tokens, user: toPublicUser(user, reset) };
  }
}

/**
 * Suspended accounts cannot sign in, except drivers: their app shows them why and how to reach the office.
 * Everything a driver does at work checks that they are active.
 */
function isLockedOut(user: UserRow): boolean {
  return user.status === 'suspended' && user.role !== 'driver';
}
