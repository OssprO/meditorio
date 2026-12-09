import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { Request } from 'express';

// Every route requires a valid access token unless it opts out with @Public(). The guard that
// enforces it lives in the auth module; these markers are shared by every module.

export const IS_PUBLIC = 'meditorio:isPublic';

/** The route works without signing in (health, register, login, refresh, logout). */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Who is calling, as the access token says. */
export interface AuthUser {
  readonly id: string;
}

export type AuthenticatedRequest = Request & { user?: AuthUser };

/** The signed-in user, as set by the access-token guard. */
export const CurrentUser = createParamDecorator((_data: unknown, context: ExecutionContext) => {
  const { user } = context.switchToHttp().getRequest<AuthenticatedRequest>();
  if (!user) throw new Error('@CurrentUser() used on a route without authentication');
  return user;
});
