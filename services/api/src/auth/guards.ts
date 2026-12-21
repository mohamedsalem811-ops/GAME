import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  HttpStatus,
  Injectable,
  Inject,
  SetMetadata,
} from '@nestjs/common';
import { eq } from 'drizzle-orm';
import { Reflector } from '@nestjs/core';
import type { Role } from '@wasly/shared';
import { ApiError } from '../common/api-error';
import { heardFrom } from '../common/contact';
import { KV_STORE, KvStore } from '../common/kv-store';
import { DB, Db } from '../db/database';
import { users } from '../db/schema';
import { AccessPayload, TokensService } from './tokens.service';

const ROLES_KEY = 'roles';
/** Limits a route to these roles. Routes without it only need a valid login. */
export const Roles = (...roles: Role[]) => SetMetadata(ROLES_KEY, roles);

export const CurrentUser = createParamDecorator(
  (_: unknown, ctx: ExecutionContext): AccessPayload => ctx.switchToHttp().getRequest().auth,
);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly tokens: TokensService,
    private readonly reflector: Reflector,
    @Inject(DB) private readonly db: Db,
    @Inject(KV_STORE) private readonly kv: KvStore,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (!token) throw new ApiError('unauthorized', HttpStatus.UNAUTHORIZED);
    const claims = await this.tokens.verifyAccess(token);
    // The token says who; the account says what they may do now, so a role change or suspension applies at once.
    const [user] = await this.db
      .select({ role: users.role, status: users.status, deletedAt: users.deletedAt, passwordChangedAt: users.passwordChangedAt, mustChangePassword: users.mustChangePassword })
      .from(users)
      .where(eq(users.id, claims.sub));
    if (!user || user.deletedAt) throw new ApiError('unauthorized', HttpStatus.UNAUTHORIZED);
    // A new or temporary password ends every sign-in from before it, at once, not when the token runs out.
    if (user.passwordChangedAt && (claims.iat ?? 0) < Math.floor(user.passwordChangedAt.getTime() / 1000)) throw new ApiError('unauthorized', HttpStatus.UNAUTHORIZED);
    // Until a new password is chosen (temporary password, or signed in with a code to reset), only the sign-in routes work.
    const path: string = req.path ?? req.url ?? '';
    if ((user.mustChangePassword || claims.reset) && !/^\/api\/(auth\/|me$)/.test(path)) throw new ApiError('password_change_required', HttpStatus.FORBIDDEN);
    // Suspended drivers keep their app, to see why and reach the office; every work action checks they are active.
    if (user.status === 'suspended' && user.role !== 'driver') throw new ApiError('account_suspended', HttpStatus.FORBIDDEN);
    req.auth = { sub: claims.sub, role: user.role, reset: !!claims.reset } satisfies AccessPayload;
    // When a driver's phone was out of reach is what lets a step saved with no signal keep its own time.
    if (user.role === 'driver') await heardFrom(this.kv, claims.sub).catch(() => undefined);

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (roles && !roles.includes(req.auth.role)) throw new ApiError('not_allowed_in_app', HttpStatus.FORBIDDEN);
    return true;
  }
}
