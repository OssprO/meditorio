import { Inject, Injectable } from '@nestjs/common';
import { MISSED_AFTER_HOURS } from '@meditorio/contracts';
import { CLOCK, type Clock } from '../../../platform/clock/clock.js';
import { Profiles } from '../../users/application/profiles.js';
import { DOSE_REPOSITORY, type DoseRepository } from '../domain/dose.js';
import { groupToday, type LocalDay, localDay, type TodayGroups } from '../domain/today.js';

export interface Today extends TodayGroups {
  readonly day: LocalDay;
  readonly timeZone: string;
}

/** `GET /doses/today`: the user's local day, plus what is still open from the last 12 h. */
@Injectable()
export class TodayDoses {
  constructor(
    @Inject(DOSE_REPOSITORY) private readonly doses: DoseRepository,
    @Inject(Profiles) private readonly profiles: Profiles,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async get(userId: string): Promise<Today> {
    const { timezone } = await this.profiles.get(userId);
    const now = this.clock.now();
    const day = localDay(now, timezone);
    const openSince = new Date(now.getTime() - MISSED_AFTER_HOURS * 3_600_000);
    const doses = await this.doses.listForDay(userId, day.start, day.end, openSince);
    return { day, timeZone: timezone, ...groupToday(doses, now, day.start) };
  }
}
