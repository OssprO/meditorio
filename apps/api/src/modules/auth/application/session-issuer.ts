import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../platform/clock/clock.js';
import type { User } from '../../users/domain/user.js';
import {
  ACCESS_TOKEN_SERVICE,
  type AccessToken,
  type AccessTokenService,
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
  SECRET_GENERATOR,
  type SecretGenerator,
} from '../domain/ports.js';
import { type NewToken, RefreshToken } from '../domain/refresh-token.js';

/** What a client gets when a session starts or continues. */
export interface IssuedSession {
  readonly user: User;
  readonly accessToken: AccessToken;
  /** Goes only into an httpOnly cookie; never into a response body. */
  readonly refreshToken: { readonly token: string; readonly expiresAt: Date };
}

/** Issues the token pair for register, sign-in and refresh. */
@Injectable()
export class SessionIssuer {
  constructor(
    @Inject(ACCESS_TOKEN_SERVICE) private readonly accessTokens: AccessTokenService,
    @Inject(SECRET_GENERATOR) private readonly secrets: SecretGenerator,
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokens: RefreshTokenRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** A new session: a new token family, for a new device or a new sign-in. */
  async start(user: User): Promise<IssuedSession> {
    const { token, next } = this.nextToken();
    const refreshToken = RefreshToken.issue(
      next,
      { id: randomUUID(), userId: user.id },
      this.clock.now(),
    );
    await this.refreshTokens.add(refreshToken);
    return this.issue(user, token, refreshToken);
  }

  /** A fresh secret for the next link of a family's chain. */
  nextToken(): { token: string; next: NewToken } {
    const { token, tokenHash } = this.secrets.refreshToken();
    return { token, next: { id: randomUUID(), tokenHash } };
  }

  async issue(user: User, token: string, refreshToken: RefreshToken): Promise<IssuedSession> {
    return {
      user,
      accessToken: await this.accessTokens.issue(user.id),
      refreshToken: { token, expiresAt: refreshToken.expiresAt },
    };
  }
}
