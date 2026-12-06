import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { and, eq, gt, isNull } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import type { Role } from '@wasly/shared';
import { APP_CONFIG, AppConfig } from '../config';
import { ApiError } from '../common/api-error';
import { DB, Db } from '../db/database';
import { refreshTokens, UserRow } from '../db/schema';

export interface AccessPayload {
  sub: string;
  role: Role;
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

@Injectable()
export class TokensService {
  constructor(
    private readonly jwt: JwtService,
    @Inject(DB) private readonly db: Db,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  async issue(user: UserRow): Promise<{ accessToken: string; refreshToken: string }> {
    const payload: AccessPayload = { sub: user.id, role: user.role };
    const accessToken = await this.jwt.signAsync(payload, {
      secret: this.config.JWT_ACCESS_SECRET,
      expiresIn: this.config.ACCESS_TOKEN_TTL_SECONDS,
    });
    const refreshToken = randomBytes(32).toString('base64url');
    const expiresAt = new Date(Date.now() + this.config.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);
    await this.db.insert(refreshTokens).values({ userId: user.id, tokenHash: sha256(refreshToken), expiresAt });
    return { accessToken, refreshToken };
  }

  async verifyAccess(token: string): Promise<AccessPayload> {
    try {
      return await this.jwt.verifyAsync<AccessPayload>(token, { secret: this.config.JWT_ACCESS_SECRET });
    } catch {
      throw new ApiError('unauthorized', HttpStatus.UNAUTHORIZED);
    }
  }

  /** Rotates: the old refresh token stops working and a new pair is issued. */
  async consumeRefresh(refreshToken: string): Promise<string> {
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
      .returning({ userId: refreshTokens.userId });
    if (!row) throw new ApiError('unauthorized', HttpStatus.UNAUTHORIZED);
    return row.userId;
  }

  async revoke(refreshToken: string): Promise<void> {
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(eq(refreshTokens.tokenHash, sha256(refreshToken)));
  }
}
