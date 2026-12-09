import { createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import type { SecretGenerator } from '../domain/ports.js';

@Injectable()
export class CryptoSecretGenerator implements SecretGenerator {
  /** 256 random bits. A fast hash is enough to store it: unlike a password, it can't be guessed. */
  refreshToken(): { token: string; tokenHash: string } {
    const token = randomBytes(32).toString('base64url');
    return { token, tokenHash: this.hashRefreshToken(token) };
  }

  hashRefreshToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }
}
