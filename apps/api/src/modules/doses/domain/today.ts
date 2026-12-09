import { DateTime } from 'luxon';
import type { Dose } from './dose.js';
import { isOpen } from './dose.js';

/** A calendar day in the user's time zone. */
export interface LocalDay {
  /** `YYYY-MM-DD`. */
  readonly date: string;
  readonly start: Date;
  /** The next day's start: 23 or 25 hours later on clock-change days. */
  readonly end: Date;
}

export function localDay(now: Date, timeZone: string): LocalDay {
  const start = DateTime.fromJSDate(now, { zone: timeZone }).startOf('day');
  return {
    date: start.toISODate() ?? '',
    start: start.toJSDate(),
    end: start.plus({ days: 1 }).toJSDate(),
  };
}

export interface TodayGroups {
  /** Open and due, oldest first: what the user should act on now. */
  readonly dueNow: Dose[];
  /** Open and not yet due, soonest first. */
  readonly upcoming: Dose[];
  /** Resolved and scheduled today, in order. */
  readonly completed: Dose[];
}

/** SPEC.md §6: the doses of `GET /doses/today`, grouped. */
export function groupToday(doses: readonly Dose[], now: Date, dayStart: Date): TodayGroups {
  const byEffective = (a: Dose, b: Dose) => a.effectiveAt.getTime() - b.effectiveAt.getTime();
  const open = doses.filter((dose) => isOpen(dose.status));
  return {
    dueNow: open.filter((dose) => dose.effectiveAt <= now).sort(byEffective),
    upcoming: open.filter((dose) => dose.effectiveAt > now).sort(byEffective),
    completed: doses
      .filter((dose) => !isOpen(dose.status) && dose.scheduledAt >= dayStart)
      .sort((a, b) => a.scheduledAt.getTime() - b.scheduledAt.getTime()),
  };
}
