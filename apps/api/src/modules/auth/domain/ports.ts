import type { RefreshToken } from './refresh-token.js';

export interface PasswordHasher {
  hash(password: string): Promise<string>;
  /** False for a wrong password and for a malformed hash. */
  verify(passwordHash: string, password: string): Promise<boolean>;
}
export const PASSWORD_HASHER = Symbol('PasswordHasher');

export interface AccessToken {
  readonly token: string;
  readonly expiresAt: Date;
}

export interface AccessTokenService {
  issue(userId: string): Promise<AccessToken>;
  /** The user id it was issued to, or null if it is forged, expired or malformed. */
  verify(token: string): Promise<string | null>;
}
export const ACCESS_TOKEN_SERVICE = Symbol('AccessTokenService');

export interface SecretGenerator {
  /** A fresh refresh token and the hash that is stored in its place. */
  refreshToken(): { token: string; tokenHash: string };
  hashRefreshToken(token: string): string;
}
export const SECRET_GENERATOR = Symbol('SecretGenerator');

export interface RefreshTokenRepository {
  findByHash(tokenHash: string): Promise<RefreshToken | null>;
  findById(id: string): Promise<RefreshToken | null>;
  add(token: RefreshToken): Promise<void>;
  /**
   * Stores the rotation of `rotated` and adds `next`, but only if `rotated` was still active
   * in storage. Returns false when another request rotated or revoked it first, so two
   * concurrent refreshes with the same token can never both succeed.
   */
  rotate(rotated: RefreshToken, next: RefreshToken): Promise<boolean>;
  revokeFamily(familyId: string, at: Date): Promise<void>;
  /** Deletes the tokens expired before `now`; they can no longer be used. Returns how many. */
  deleteExpired(now: Date): Promise<number>;
}
export const REFRESH_TOKEN_REPOSITORY = Symbol('RefreshTokenRepository');
