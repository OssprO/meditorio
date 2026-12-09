import { type CanActivate, type ExecutionContext, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { type AuthenticatedRequest, IS_PUBLIC } from '../../../platform/http/auth.js';
import { UnauthenticatedError } from '../../../shared/errors.js';
import { ACCESS_TOKEN_SERVICE, type AccessTokenService } from '../domain/ports.js';

/**
 * Global guard: every route needs `Authorization: Bearer <access token>` unless marked
 * @Public(). It establishes *who* is calling; each use case filters its data by that user.
 */
@Injectable()
export class AccessTokenGuard implements CanActivate {
  constructor(
    @Inject(Reflector) private readonly reflector: Reflector,
    @Inject(ACCESS_TOKEN_SERVICE) private readonly accessTokens: AccessTokenService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) return true;

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, token] = request.headers.authorization?.split(' ') ?? [];
    const userId = scheme === 'Bearer' && token ? await this.accessTokens.verify(token) : null;
    if (!userId) {
      throw new UnauthenticatedError('UNAUTHENTICATED', 'A valid access token is required');
    }
    request.user = { id: userId };
    return true;
  }
}
