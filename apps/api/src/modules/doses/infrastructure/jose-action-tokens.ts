import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { doseActionSchema } from '@meditorio/contracts';
import { jwtVerify, SignJWT } from 'jose';
import type { AppConfig } from '../../../platform/config/config.module.js';
import type { ActionClaims, ActionTokens } from '../domain/action-tokens.js';

const ALGORITHM = 'HS256';
const ISSUER = 'meditorio';
/** Not the access tokens' audience, and not their secret either: neither passes for the other. */
const AUDIENCE = 'meditorio-dose-action';
const LIFETIME_SECONDS = 24 * 3600;

@Injectable()
export class JoseActionTokens implements ActionTokens {
  private readonly secret: Uint8Array;

  constructor(@Inject(ConfigService) config: AppConfig) {
    this.secret = new TextEncoder().encode(config.get('ACTION_TOKEN_SECRET', { infer: true }));
  }

  sign(claims: ActionClaims, now: Date): Promise<string> {
    const issuedAt = Math.floor(now.getTime() / 1000);
    return new SignJWT({ dose: claims.doseId, act: claims.action, ver: claims.version })
      .setProtectedHeader({ alg: ALGORITHM })
      .setSubject(claims.userId)
      .setIssuer(ISSUER)
      .setAudience(AUDIENCE)
      .setIssuedAt(issuedAt)
      .setExpirationTime(issuedAt + LIFETIME_SECONDS)
      .sign(this.secret);
  }

  async verify(token: string, now: Date): Promise<ActionClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.secret, {
        algorithms: [ALGORITHM],
        issuer: ISSUER,
        audience: AUDIENCE,
        currentDate: now,
        requiredClaims: ['sub', 'exp'],
      });
      const action = doseActionSchema.safeParse(payload['act']);
      const { dose, ver } = payload as { dose?: unknown; ver?: unknown };
      if (!action.success || typeof dose !== 'string' || typeof ver !== 'number' || !payload.sub) {
        return null;
      }
      return { doseId: dose, action: action.data, userId: payload.sub, version: ver };
    } catch {
      return null; // bad signature, expired or malformed
    }
  }
}
