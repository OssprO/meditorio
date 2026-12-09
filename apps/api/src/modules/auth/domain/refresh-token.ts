import { REFRESH_TOKEN_DAYS } from '@meditorio/contracts';
import { ConflictError } from '../../../shared/errors.js';

const DAY_MS = 86_400_000;

/**
 * How long a token stays forgivable after its rotation: the response that carried its
 * successor may have been lost (a phone on a bad network), so the client retries with the
 * token it still has. Within this margin that counts as using the successor, as long as
 * nobody did.
 */
export const REFRESH_REUSE_GRACE_MS = 30_000;

/**
 * - `ACTIVE`: can be exchanged for a new pair of tokens, once.
 * - `ROTATED`: already exchanged. Presenting it again means someone else has a copy.
 * - `EXPIRED`: unused for `REFRESH_TOKEN_DAYS`.
 * - `REVOKED`: its session ended (logout, or a detected reuse).
 */
export type RefreshTokenState = 'ACTIVE' | 'ROTATED' | 'EXPIRED' | 'REVOKED';

export interface RefreshTokenProps {
  readonly id: string;
  /** Every token issued from one sign-in shares it, so the whole chain can be revoked. */
  readonly familyId: string;
  readonly userId: string;
  /** Only a hash is stored: a database leak does not leak usable tokens. */
  readonly tokenHash: string;
  readonly expiresAt: Date;
  readonly rotatedAt: Date | null;
  /** The token it was exchanged for; null until it rotates. */
  readonly replacedById: string | null;
  readonly revokedAt: Date | null;
}

/** What the caller supplies for a new token: an id and the hash of a fresh random secret. */
export interface NewToken {
  readonly id: string;
  readonly tokenHash: string;
}

/**
 * One link of a session's refresh-token chain (OWASP's rotation with reuse detection). Using
 * a token rotates it: it becomes `ROTATED` and a successor in the same family takes its
 * place. A thief who copied a token and the legitimate user cannot both keep using it: as
 * soon as one of them presents the already rotated token, the whole family is revoked.
 */
export class RefreshToken {
  private constructor(private readonly props: RefreshTokenProps) {}

  static issue(token: NewToken, family: { id: string; userId: string }, now: Date): RefreshToken {
    return new RefreshToken({
      ...token,
      familyId: family.id,
      userId: family.userId,
      expiresAt: new Date(now.getTime() + REFRESH_TOKEN_DAYS * DAY_MS),
      rotatedAt: null,
      replacedById: null,
      revokedAt: null,
    });
  }

  static restore(props: RefreshTokenProps): RefreshToken {
    return new RefreshToken(props);
  }

  get id(): string {
    return this.props.id;
  }

  get familyId(): string {
    return this.props.familyId;
  }

  get userId(): string {
    return this.props.userId;
  }

  get tokenHash(): string {
    return this.props.tokenHash;
  }

  get expiresAt(): Date {
    return this.props.expiresAt;
  }

  get rotatedAt(): Date | null {
    return this.props.rotatedAt;
  }

  get replacedById(): string | null {
    return this.props.replacedById;
  }

  get revokedAt(): Date | null {
    return this.props.revokedAt;
  }

  /** Revocation wins over rotation, which wins over expiry. */
  stateAt(now: Date): RefreshTokenState {
    if (this.props.revokedAt) return 'REVOKED';
    if (this.props.rotatedAt) return 'ROTATED';
    if (now >= this.props.expiresAt) return 'EXPIRED';
    return 'ACTIVE';
  }

  /**
   * Whether presenting this token again may still be a lost response rather than a stolen
   * copy: it rotated less than `REFRESH_REUSE_GRACE_MS` ago. The caller then exchanges its
   * successor instead, if that one is still unused.
   */
  isForgivableAt(now: Date): boolean {
    const { rotatedAt, replacedById } = this.props;
    return (
      this.stateAt(now) === 'ROTATED' &&
      replacedById !== null &&
      rotatedAt !== null &&
      now.getTime() < rotatedAt.getTime() + REFRESH_REUSE_GRACE_MS
    );
  }

  /** Exchanges this token for its successor in the same family. */
  rotate(successor: NewToken, now: Date): { rotated: RefreshToken; next: RefreshToken } {
    const state = this.stateAt(now);
    if (state !== 'ACTIVE') {
      throw new ConflictError('REFRESH_TOKEN_NOT_ACTIVE', `Refresh token ${this.id} is ${state}`);
    }
    return {
      rotated: new RefreshToken({ ...this.props, rotatedAt: now, replacedById: successor.id }),
      next: RefreshToken.issue(successor, { id: this.familyId, userId: this.userId }, now),
    };
  }
}
