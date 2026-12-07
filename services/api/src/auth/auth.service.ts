import { HttpStatus, Injectable } from '@nestjs/common';
import { AuthTokens, ClientApp, roleAllowedInApp } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { toPublicUser, UsersService } from '../users/users.service';
import { OtpService } from './otp.service';
import { TokensService } from './tokens.service';
import type { UserRow } from '../db/schema';

@Injectable()
export class AuthService {
  constructor(
    private readonly otp: OtpService,
    private readonly users: UsersService,
    private readonly tokens: TokensService,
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
    return this.issueFor(user, app);
  }

  async refresh(refreshToken: string): Promise<AuthTokens> {
    const userId = await this.tokens.consumeRefresh(refreshToken);
    const user = await this.users.findById(userId);
    if (!user) throw new ApiError('unauthorized', HttpStatus.UNAUTHORIZED);
    if (isLockedOut(user)) throw new ApiError('account_suspended', HttpStatus.FORBIDDEN);
    const tokens = await this.tokens.issue(user);
    return { ...tokens, user: toPublicUser(user) };
  }

  logout(refreshToken: string) {
    return this.tokens.revoke(refreshToken);
  }

  private async issueFor(user: UserRow, app: ClientApp): Promise<AuthTokens> {
    if (!roleAllowedInApp(user.role, app)) throw new ApiError('not_allowed_in_app', HttpStatus.FORBIDDEN);
    if (isLockedOut(user)) throw new ApiError('account_suspended', HttpStatus.FORBIDDEN);
    const tokens = await this.tokens.issue(user);
    return { ...tokens, user: toPublicUser(user) };
  }
}

/**
 * Suspended accounts cannot sign in, except drivers: their app shows them why and how to reach the office.
 * Everything a driver does at work checks that they are active.
 */
function isLockedOut(user: UserRow): boolean {
  return user.status === 'suspended' && user.role !== 'driver';
}
