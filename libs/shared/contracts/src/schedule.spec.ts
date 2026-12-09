import { describe, expect, it } from 'vitest';
import { medicationScheduleSchema, scheduledDoseCount } from './schedule.js';

const firstDoseAt = '2026-12-08T08:00:00-06:00';

describe('medicationScheduleSchema', () => {
  it('parses an interval schedule', () => {
    const schedule = { scheduleMode: 'INTERVAL', firstDoseAt, durationDays: 7, intervalHours: 8 };
    expect(medicationScheduleSchema.parse(schedule)).toEqual(schedule);
  });

  it('sorts fixed times and drops repeats', () => {
    const parsed = medicationScheduleSchema.parse({
      scheduleMode: 'FIXED_TIMES',
      firstDoseAt,
      durationDays: 3,
      fixedTimes: ['20:00', '08:00', '20:00'],
    });
    expect(parsed).toMatchObject({ fixedTimes: ['08:00', '20:00'] });
  });

  it.each([
    ['a time out of range', { scheduleMode: 'FIXED_TIMES', fixedTimes: ['24:00'] }],
    ['no fixed times', { scheduleMode: 'FIXED_TIMES', fixedTimes: [] }],
    ['an interval schedule without hours', { scheduleMode: 'INTERVAL' }],
    ['zero hours', { scheduleMode: 'INTERVAL', intervalHours: 0 }],
    ['a fractional duration', { scheduleMode: 'INTERVAL', intervalHours: 8, durationDays: 1.5 }],
    [
      'a first dose without offset',
      { scheduleMode: 'INTERVAL', intervalHours: 8, firstDoseAt: '2026-12-08T08:00:00' },
    ],
    ['too many doses', { scheduleMode: 'INTERVAL', intervalHours: 1, durationDays: 365 }],
  ])('rejects %s', (_case, override) => {
    const result = medicationScheduleSchema.safeParse({
      firstDoseAt,
      durationDays: 7,
      ...override,
    });
    expect(result.success).toBe(false);
  });
});

describe('scheduledDoseCount', () => {
  it.each([
    [8, 7, 21],
    [5, 1, 5],
    [48, 3, 2],
    [24, 1, 1],
  ])('every %i h for %i days is %i doses', (intervalHours, durationDays, expected) => {
    expect(scheduledDoseCount({ scheduleMode: 'INTERVAL', intervalHours, durationDays })).toBe(
      expected,
    );
  });

  it('counts distinct fixed times once per day', () => {
    expect(
      scheduledDoseCount({
        scheduleMode: 'FIXED_TIMES',
        durationDays: 10,
        fixedTimes: ['08:00', '20:00', '08:00'],
      }),
    ).toBe(20);
  });
});
