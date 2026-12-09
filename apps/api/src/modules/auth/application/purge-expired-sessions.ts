import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../platform/clock/clock.js';
import { REFRESH_TOKEN_REPOSITORY, type RefreshTokenRepository } from '../domain/ports.js';

/** Once a day: refresh tokens past their expiry are dead weight in the table. */
@Injectable()
export class PurgeExpiredSessions {
  constructor(
    @Inject(REFRESH_TOKEN_REPOSITORY) private readonly tokens: RefreshTokenRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  run(): Promise<number> {
    return this.tokens.deleteExpired(this.clock.now());
  }
}
