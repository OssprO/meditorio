import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PurgeExpiredSessions } from '../application/purge-expired-sessions.js';

/** Only runs when JOBS_ENABLED (AppModule registers the scheduler). */
@Injectable()
export class SessionJobs {
  private readonly logger = new Logger(SessionJobs.name);

  constructor(@Inject(PurgeExpiredSessions) private readonly purge: PurgeExpiredSessions) {}

  /** 04:15 UTC, a quiet hour in Mexico. */
  @Cron('0 15 4 * * *', { name: 'purge-expired-sessions' })
  async purgeExpired(): Promise<void> {
    try {
      const deleted = await this.purge.run();
      this.logger.log({ deleted }, 'Expired refresh tokens deleted');
    } catch (error) {
      this.logger.error({ err: error }, 'Purging expired refresh tokens failed');
    }
  }
}
