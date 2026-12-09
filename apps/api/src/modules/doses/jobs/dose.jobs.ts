import { Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { DoseMaintenance } from '../application/dose-maintenance.js';
import { DoseScheduler } from '../application/dose-scheduler.js';

/** The timers. They only run when JOBS_ENABLED (AppModule registers the scheduler). */
@Injectable()
export class DoseJobs {
  private readonly logger = new Logger(DoseJobs.name);

  constructor(
    @Inject(DoseScheduler) private readonly scheduler: DoseScheduler,
    @Inject(DoseMaintenance) private readonly maintenance: DoseMaintenance,
  ) {}

  /** Second 0 of every minute: doses are scheduled to the minute. */
  @Cron('0 * * * * *', { name: 'dose-notifications' })
  async dispatch(): Promise<void> {
    try {
      const notified = await this.scheduler.dispatchDue();
      if (notified > 0) this.logger.log({ notified }, 'Dose notifications sent');
    } catch (error) {
      this.logger.error({ err: error }, 'Dose notifications failed');
    }
  }

  /** Every 5 minutes, at second 30 so it never races the dispatch at second 0. */
  @Cron('30 */5 * * * *', { name: 'dose-maintenance' })
  async maintain(): Promise<void> {
    try {
      const result = await this.maintenance.run();
      if (result.missed > 0 || result.completed > 0) this.logger.log(result, 'Doses maintained');
    } catch (error) {
      this.logger.error({ err: error }, 'Dose maintenance failed');
    }
  }
}
