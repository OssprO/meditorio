import { Inject, Injectable } from '@nestjs/common';
import { generateDoses } from '@meditorio/schedule-engine';
import { Profiles } from '../../users/application/profiles.js';
import type { DosePlanner } from '../domain/treatment-edit.js';

/**
 * The schedule engine, set to a user's time zone: FIXED_TIMES are wall-clock times there.
 * The zone is read when a treatment is created or edited; changing it later moves no dose.
 */
@Injectable()
export class ScheduleGenerator {
  constructor(@Inject(Profiles) private readonly profiles: Profiles) {}

  async forUser(userId: string): Promise<DosePlanner> {
    const { timezone } = await this.profiles.get(userId);
    return (plan) => generateDoses(plan, timezone);
  }
}
