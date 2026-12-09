import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../platform/clock/clock.js';
import { DOSE_DISPATCH_REPOSITORY, type DoseDispatchRepository } from '../domain/notices.js';

/** Every 5 minutes: gives up on forgotten doses, then closes finished treatments. */
@Injectable()
export class DoseMaintenance {
  constructor(
    @Inject(DOSE_DISPATCH_REPOSITORY) private readonly dispatch: DoseDispatchRepository,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async run(): Promise<{ missed: number; completed: number }> {
    const now = this.clock.now();
    const missed = await this.dispatch.markMissed(now);
    const completed = await this.dispatch.completeFinished(now);
    return { missed, completed };
  }
}
