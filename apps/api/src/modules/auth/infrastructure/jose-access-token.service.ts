import { ACCESS_TOKEN_MINUTES } from '@meditorio/contracts';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { jwtVerify, SignJWT } from 'jose';
import { CLOCK, type Clock } from '../../../platform/clock/clock.js';
import type { AppConfig } from '../../../platform/config/config.module.js';
import type { AccessToken, AccessTokenService } from '../domain/ports.js';

const ALGORITHM = 'HS256';
const ISSUER = 'meditorio';
const AUDIENCE = 'meditorio-web';

/**
 * Access tokens as JWTs signed with HMAC-SHA256. The API both signs and verifies them, so a
 * shared secret is enough. The only claim that matters is `sub`, the user id: what a user may
 * see is decided by the use cases, from the database.
 */
@Injectable()
export class JoseAccessTokenService implements AccessTokenService {
  private readonly secret: Uint8Array;

  constructor(
    @Inject(ConfigService) config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {
    this.secret = new TextEncoder().encode(config.get('JWT_SECRET', { infer: true }));
  }

  async issue(userId: string): Promise<AccessToken> {
    const issuedAt = Math.floor(this.clock.now().getTime() / 1000);
    const expiresAt = issuedAt + ACCESS_TOKEN_MINUTES * 60;
    const token = await new SignJWT()
      .setProtectedHeader({ alg: ALGORITHM })
      .setSubject(userId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt(issuedAt)
      .setExpirationTime(expiresAt)
      .sign(this.secret);
    return { token, expiresAt: new Date(expiresAt * 1000) };
  }

  async verify(token: string): Promise<string | null> {
    try {
      const { payload } = await jwtVerify(token, this.secret, {
        algorithms: [ALGORITHM],
        issuer: ISSUER,
        audience: AUDIENCE,
        currentDate: this.clock.now(),
        requiredClaims: ['sub', 'exp'],
      });
      return payload.sub ?? null;
    } catch {
      return null; // bad signature, expired or malformed
    }
  }
}
