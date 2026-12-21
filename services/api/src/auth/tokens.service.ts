import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import type { Role } from '@wasly/shared';
import { APP_CONFIG, AppConfig } from '../config';
import { ApiError } from '../common/api-error';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { refreshTokens, UserRow } from '../db/schema';

export interface AccessPayload {
  sub: string;
  role: Role;
  /** This session came from an SMS code for an account with a password: it may only choose a new one. */
  reset?: boolean;
  iat?: number;
}

export const REFRESH_GRACE_SECONDS = 30;

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class TokensService {
  constructor(
    private readonly jwt: JwtService,
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(KV_STORE) private readonly kv: KvStore,
  ) {}

  async issue(user: UserRow, reset = false): Promise<{ accessToken: string; refreshToken: string }> {
    const payload: AccessPayload = reset ? { sub: user.id, role: user.role, reset: true } : { sub: user.id, role: user.role };
    const accessToken = await this.jwt.signAsync(payload, {
      secret: this.config.JWT_ACCESS_SECRET,
      expiresIn: this.config.ACCESS_TOKEN_TTL_SECONDS,
    });
    const refreshToken = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + this.config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
    await this.db.insert(refreshTokens).values({ userId: user.id, tokenHash: sha256(refreshToken), expiresAt, reset });
    return { accessToken, refreshToken };
  }

  async verifyAccess(token: string): Promise<AccessPayload> {
    try {
      return await this.jwt.verifyAsync<AccessPayload>(token, { secret: this.config.JWT_ACCESS_SECRET });
    } catch {
      throw new ApiError('unauthorized', HttpStatus.UNAUTHORIZED);
    }
  }

  /**
   * Rotates: the old refresh token stops working and a new pair is issued.
   * For REFRESH_GRACE_SECONDS after rotating, the old token still works, so two
   * requests that refresh at the same moment do not log the user out.
   */
  async consumeRefresh(refreshToken: string): Promise<{ userId: string; reset: boolean }> {
    const graceKey = `refresh:grace:${sha256(refreshToken)}`;
    const [row] = await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(refreshTokens.tokenHash, sha256(refreshToken)),
          isNull(refreshTokens.revokedAt),
          gt(refreshTokens.expiresAt, new Date()),
        ),
      )
      .returning({ userId: refreshTokens.userId, reset: refreshTokens.reset });
    if (!row) {
      const grace = await this.kv.get(graceKey);
      if (grace) {
        const [userId, flag] = grace.split(':');
        return { userId: userId!, reset: flag === 'r' };
      }
      throw new ApiError('unauthorized', HttpStatus.UNAUTHORIZED);
    }
    await this.kv.set(graceKey, `${row.userId}:${row.reset ? 'r' : ''}`, REFRESH_GRACE_SECONDS);
    return row;
  }

  async revoke(refreshToken: string): Promise<void> {
    await this.kv.del(`refresh:grace:${sha256(refreshToken)}`);
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(eq(refreshTokens.tokenHash, sha256(refreshToken)));
  }

  /** Signs the person out everywhere: after a password change or reset. */
  async revokeAllFor(userId: string): Promise<void> {
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)));
  }
}
