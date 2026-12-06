import {
  CanActivate,
  createParamDecorator,
  ExecutionContext,
  HttpStatus,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@wasly/shared';
import { ApiError } from '../common/api-error';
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
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest();
    const header: string | undefined = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : undefined;
    if (!token) throw new ApiError('unauthorized', HttpStatus.UNAUTHORIZED);
    req.auth = await this.tokens.verifyAccess(token);

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(ROLES_KEY, [ctx.getHandler(), ctx.getClass()]);
    if (roles && !roles.includes(req.auth.role)) throw new ApiError('not_allowed_in_app', HttpStatus.FORBIDDEN);
    return true;
  }
}
