import { z } from 'zod';
import { ScheduleMode } from './enums.js';
import {
  MAX_DOSES_PER_MEDICATION,
  MAX_DURATION_DAYS,
  MAX_FIXED_TIMES,
  MAX_INTERVAL_HOURS,
} from './rules.js';

/** A local time of the day, 24 h: `08:00`, `23:30`. */
export const localTimeSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Expected a 24 h time such as 08:00');

/** An instant as ISO 8601 with its offset: `2026-12-08T08:00:00-06:00` or `…Z`. */
export const isoInstantSchema = z.iso.datetime({ offset: true });

const common = {
  /** The first dose. */
  firstDoseAt: isoInstantSchema,
  durationDays: z.int().min(1).max(MAX_DURATION_DAYS),
};

export const intervalScheduleSchema = z.object({
  scheduleMode: z.literal(ScheduleMode.INTERVAL),
  ...common,
  intervalHours: z.int().min(1).max(MAX_INTERVAL_HOURS),
});

export const fixedTimesScheduleSchema = z.object({
  scheduleMode: z.literal(ScheduleMode.FIXED_TIMES),
  ...common,
  /** Sorted and without repeats once parsed. */
  fixedTimes: z
    .array(localTimeSchema)
    .min(1)
    .max(MAX_FIXED_TIMES)
    .transform((times) => [...new Set(times)].sort()),
});

/**
 * When a medication is taken. Treatments (Hito 3) add the medication's name, dosage and
 * instructions to it.
 */
export const medicationScheduleSchema = z
  .discriminatedUnion('scheduleMode', [intervalScheduleSchema, fixedTimesScheduleSchema])
  .refine((schedule) => scheduledDoseCount(schedule) <= MAX_DOSES_PER_MEDICATION, {
    message: `A medication may have at most ${MAX_DOSES_PER_MEDICATION} doses`,
    path: ['durationDays'],
  });
export type MedicationSchedule = z.output<typeof medicationScheduleSchema>;

/**
 * How many doses a schedule makes. Doses fall in the window that starts at the first dose and
 * lasts `durationDays`: every `intervalHours` (the last one may be closer than an interval to
 * the end), or once a day at each distinct time.
 */
export function scheduledDoseCount(
  schedule:
    | { scheduleMode: typeof ScheduleMode.INTERVAL; durationDays: number; intervalHours: number }
    | {
        scheduleMode: typeof ScheduleMode.FIXED_TIMES;
        durationDays: number;
        fixedTimes: readonly string[];
      },
): number {
  return schedule.scheduleMode === ScheduleMode.INTERVAL
    ? Math.ceil((schedule.durationDays * 24) / schedule.intervalHours)
    : schedule.durationDays * new Set(schedule.fixedTimes).size;
}
