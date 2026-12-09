import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../platform/clock/clock.js';
import { UnauthenticatedError } from '../../../shared/errors.js';
import { USER_REPOSITORY, type UserRepository } from '../../users/domain/user.js';
import {
  REFRESH_TOKEN_REPOSITORY,
  type RefreshTokenRepository,
  SECRET_GENERATOR,
  type SecretGenerator,
} from '../domain/ports.js';
import type { RefreshToken } from '../domain/refresh-token.js';
import { type IssuedSession, SessionIssuer } from './session-issuer.js';

type Outcome =
  | { readonly ok: true; readonly session: IssuedSession }
  | { readonly ok: false; readonly code: 'SESSION_INVALID' | 'REFRESH_TOKEN_REUSED' };

/**
 * Exchanges a refresh token for a new pair (rotation). A token that was already exchanged
 * means a copy is in someone else's hands: the whole family is revoked, and both the thief
 * and the user must sign in again.
 *
 * Except right after its rotation, while its successor is unused: then the response that
 * carried the successor was most likely lost, and the client is retrying. The successor is
 * exchanged in its place, so the chain stays one active token long.
 */
@Injectable()
export class RefreshSession {
  constructor(
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly refreshTokens: RefreshTokenRepository,
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(SECRET_GENERATOR) private readonly secrets: SecretGenerator,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(SessionIssuer) private readonly sessions: SessionIssuer,
  ) {}

  async execute(token: string): Promise<IssuedSession> {
    const outcome = await this.rotate(token);
    if (!outcome.ok) {
      throw new UnauthenticatedError(outcome.code, 'The session is no longer valid');
    }
    return outcome.session;
  }

  private async rotate(token: string): Promise<Outcome> {
    const now = this.clock.now();
    const presented = await this.refreshTokens.findByHash(this.secrets.hashRefreshToken(token));
    if (!presented) return { ok: false, code: 'SESSION_INVALID' };

    const outcome = await this.exchange(presented, now);
    if (outcome !== 'LOST_RACE') return outcome;
    // Another request rotated it between our read and our write. That is often this same
    // client: its first try is still running when the retry arrives. Once that rotation is
    // in, the retry is forgiven like any other; otherwise it is a reuse.
    const settled = await this.refreshTokens.findById(presented.id);
    const retried = settled && (await this.exchange(settled, now));
    if (retried && retried !== 'LOST_RACE') return retried;
    await this.refreshTokens.revokeFamily(presented.familyId, now);
    return { ok: false, code: 'REFRESH_TOKEN_REUSED' };
  }

  private async exchange(presented: RefreshToken, now: Date): Promise<Outcome | 'LOST_RACE'> {
    const current = await this.forgiven(presented, now);
    const state = current.stateAt(now);
    if (state === 'ROTATED') {
      await this.refreshTokens.revokeFamily(current.familyId, now);
      return { ok: false, code: 'REFRESH_TOKEN_REUSED' };
    }
    if (state !== 'ACTIVE') return { ok: false, code: 'SESSION_INVALID' };

    const user = await this.users.findById(current.userId);
    if (!user) return { ok: false, code: 'SESSION_INVALID' };

    const fresh = this.sessions.nextToken();
    const { rotated, next } = current.rotate(fresh.next, now);
    if (!(await this.refreshTokens.rotate(rotated, next))) return 'LOST_RACE';
    return { ok: true, session: await this.sessions.issue(user, fresh.token, next) };
  }

  /** The token to exchange: the one presented, or its unused successor if it is forgivable. */
  private async forgiven(presented: RefreshToken, now: Date): Promise<RefreshToken> {
    if (!presented.isForgivableAt(now) || !presented.replacedById) return presented;
    const successor = await this.refreshTokens.findById(presented.replacedById);
    return successor?.stateAt(now) === 'ACTIVE' ? successor : presented;
  }
}
