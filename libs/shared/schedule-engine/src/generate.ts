import { ScheduleMode } from '@meditorio/contracts';
import { DateTime, IANAZone } from 'luxon';

/** What decides when a medication is taken: a stored `Medication` row fits it as is. */
export interface ScheduleInput {
  readonly scheduleMode: ScheduleMode;
  readonly firstDoseAt: Date;
  readonly durationDays: number;
  readonly intervalHours?: number | null;
  /** Local `HH:mm` times, for FIXED_TIMES. */
  readonly fixedTimes?: readonly string[];
}

const HOUR_MS = 3_600_000;

/**
 * The instants of every dose of a medication, in order (PLAN.md §2.7).
 *
 * - INTERVAL: every `intervalHours` real hours from the first dose, while inside the
 *   `durationDays × 24 h` window that starts there. A clock change does not move them: the body
 *   counts hours, not wall-clock times.
 * - FIXED_TIMES: each time of the day in `timeZone`, every day of the window that starts at the
 *   first dose and lasts `durationDays` local days. The first dose bounds the window: if it is
 *   not one of the times, the next time is the first dose.
 *
 * Seconds are dropped, so doses line up with the scheduler, which runs at second 0.
 */
export function generateDoses(schedule: ScheduleInput, timeZone: string): Date[] {
  assertPositiveInteger('durationDays', schedule.durationDays);
  const firstDose = DateTime.fromJSDate(schedule.firstDoseAt, { zone: zoneOf(timeZone) });
  if (!firstDose.isValid) throw new RangeError('firstDoseAt is not a valid date');
  const start = firstDose.startOf('minute');

  switch (schedule.scheduleMode) {
    case ScheduleMode.INTERVAL:
      return intervalDoses(start, schedule.durationDays, schedule.intervalHours);
    case ScheduleMode.FIXED_TIMES:
      return fixedTimeDoses(start, schedule.durationDays, schedule.fixedTimes);
  }
}

function intervalDoses(
  start: DateTime,
  durationDays: number,
  intervalHours: number | null | undefined,
): Date[] {
  if (intervalHours == null) throw new RangeError('An INTERVAL schedule needs intervalHours');
  assertPositiveInteger('intervalHours', intervalHours);
  const count = Math.ceil((durationDays * 24) / intervalHours);
  const first = start.toMillis();
  return Array.from({ length: count }, (_, i) => new Date(first + i * intervalHours * HOUR_MS));
}

function fixedTimeDoses(
  start: DateTime,
  durationDays: number,
  fixedTimes: readonly string[] | undefined,
): Date[] {
  const times = [...new Set(fixedTimes ?? [])].map(parseLocalTime);
  if (times.length === 0) throw new RangeError('A FIXED_TIMES schedule needs fixedTimes');
  // Local days: across a clock change the window is 23 or 25 real hours longer or shorter.
  const end = start.plus({ days: durationDays });

  const doses = new Map<number, Date>();
  for (let day = start.startOf('day'); day <= end; day = day.plus({ days: 1 })) {
    for (const time of times) {
      const dose = atLocalTime(day, time);
      // Two times can meet after a clock change (02:30 skipped forward onto 03:30): one dose.
      if (dose >= start && dose < end) doses.set(dose.toMillis(), dose.toJSDate());
    }
  }
  return [...doses.values()].sort((a, b) => a.getTime() - b.getTime());
}

interface LocalTime {
  readonly hour: number;
  readonly minute: number;
}

function parseLocalTime(value: string): LocalTime {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) throw new RangeError(`"${value}" is not a 24 h HH:mm time`);
  return { hour: Number(match[1]), minute: Number(match[2]) };
}

/**
 * The instant `time` reaches on `day`'s wall clock. A time the clock skips (spring forward)
 * moves forward by the jump, as Luxon does (02:30 → 03:30). A time the clock goes through
 * twice (fall back) is its first occurrence; Luxon alone would pick the second.
 */
function atLocalTime(day: DateTime, { hour, minute }: LocalTime): DateTime {
  const local = day.set({ hour, minute });
  const [earliest] = local.getPossibleOffsets().sort((a, b) => a.toMillis() - b.toMillis());
  return earliest ?? local;
}

function zoneOf(timeZone: string): IANAZone {
  const zone = IANAZone.create(timeZone);
  if (!zone.isValid) throw new RangeError(`Unknown time zone: ${timeZone}`);
  return zone;
}

function assertPositiveInteger(name: string, value: number): void {
  if (!Number.isInteger(value) || value < 1) {
    throw new RangeError(`${name} must be a positive integer, got ${value}`);
  }
}

/** The last dose among all of a treatment's medications: the treatment's `endAt`. */
export function computeEndAt(scheduledAts: Iterable<Date>): Date | null {
  let last: Date | null = null;
  for (const at of scheduledAts) if (!last || at > last) last = at;
  return last;
}
