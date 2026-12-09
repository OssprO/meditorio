import { describe, expect, it } from 'vitest';
import { computeEndAt, generateDoses, type ScheduleInput } from './generate.js';

const MEXICO = 'America/Mexico_City';
const NEW_YORK = 'America/New_York';
const MADRID = 'Europe/Madrid';

const iso = (dates: Date[]) => dates.map((date) => date.toISOString());

function interval(firstDoseAt: string, intervalHours: number, durationDays: number): ScheduleInput {
  return {
    scheduleMode: 'INTERVAL',
    firstDoseAt: new Date(firstDoseAt),
    intervalHours,
    durationDays,
  };
}

function fixed(firstDoseAt: string, fixedTimes: string[], durationDays: number): ScheduleInput {
  return {
    scheduleMode: 'FIXED_TIMES',
    firstDoseAt: new Date(firstDoseAt),
    fixedTimes,
    durationDays,
  };
}

describe('generateDoses: INTERVAL', () => {
  it('every 8 h for 7 days is 21 doses, 8 h apart', () => {
    const doses = generateDoses(interval('2026-12-08T08:00:00-06:00', 8, 7), MEXICO);
    expect(doses).toHaveLength(21);
    expect(doses[0]?.toISOString()).toBe('2026-12-08T14:00:00.000Z');
    expect(doses.at(-1)?.toISOString()).toBe('2026-12-15T06:00:00.000Z');
    for (let i = 1; i < doses.length; i++) {
      expect(doses[i]!.getTime() - doses[i - 1]!.getTime()).toBe(8 * 3_600_000);
    }
  });

  it.each([
    [6, 2, 8],
    [12, 5, 10],
    [24, 3, 3],
  ])('every %i h for %i days is %i doses', (hours, days, count) => {
    expect(generateDoses(interval('2026-12-08T08:00:00-06:00', hours, days), MEXICO)).toHaveLength(
      count,
    );
  });

  it('keeps a last dose closer than one interval to the end when hours do not divide the window', () => {
    expect(iso(generateDoses(interval('2026-12-08T00:00:00Z', 5, 1), 'UTC'))).toEqual([
      '2026-12-08T00:00:00.000Z',
      '2026-12-08T05:00:00.000Z',
      '2026-12-08T10:00:00.000Z',
      '2026-12-08T15:00:00.000Z',
      '2026-12-08T20:00:00.000Z',
    ]);
    const sevens = generateDoses(interval('2026-12-08T00:00:00Z', 7, 2), 'UTC');
    expect(sevens).toHaveLength(7);
    expect(sevens.at(-1)?.toISOString()).toBe('2026-12-09T18:00:00.000Z');
  });

  it('gives an interval longer than the window just the first dose', () => {
    expect(iso(generateDoses(interval('2026-12-08T09:00:00Z', 72, 1), 'UTC'))).toEqual([
      '2026-12-08T09:00:00.000Z',
    ]);
    expect(generateDoses(interval('2026-12-08T09:00:00Z', 48, 3), 'UTC')).toHaveLength(2);
  });

  it('drops the seconds of the first dose', () => {
    const [first] = generateDoses(interval('2026-12-08T08:00:42.123-06:00', 8, 1), MEXICO);
    expect(first?.toISOString()).toBe('2026-12-08T14:00:00.000Z');
  });

  it('counts real hours across a clock change, so the wall-clock times shift', () => {
    // 20:00 EST on the eve of spring forward, then 8 real hours later is 05:00 EDT.
    const doses = generateDoses(interval('2026-03-07T20:00:00-05:00', 8, 1), NEW_YORK);
    expect(iso(doses)).toEqual([
      '2026-03-08T01:00:00.000Z',
      '2026-03-08T09:00:00.000Z',
      '2026-03-08T17:00:00.000Z',
    ]);
  });

  it.each([
    ['no intervalHours', { intervalHours: null }],
    ['zero hours', { intervalHours: 0 }],
    ['fractional hours', { intervalHours: 1.5 }],
    ['zero days', { durationDays: 0 }],
    ['an invalid date', { firstDoseAt: new Date('nope') }],
  ])('rejects %s', (_case, override) => {
    const schedule = { ...interval('2026-12-08T08:00:00Z', 8, 1), ...override };
    expect(() => generateDoses(schedule, 'UTC')).toThrow(RangeError);
  });

  it('rejects an unknown time zone', () => {
    expect(() => generateDoses(interval('2026-12-08T08:00:00Z', 8, 1), 'Mars/Base')).toThrow(
      'Unknown time zone',
    );
  });
});

describe('generateDoses: FIXED_TIMES', () => {
  it('starts at the next fixed time after a first dose between times', () => {
    const doses = generateDoses(fixed('2026-12-08T10:00:00-06:00', ['08:00', '20:00'], 2), MEXICO);
    expect(iso(doses)).toEqual([
      '2026-12-09T02:00:00.000Z', // 12-08 20:00
      '2026-12-09T14:00:00.000Z', // 12-09 08:00
      '2026-12-10T02:00:00.000Z', // 12-09 20:00
      '2026-12-10T14:00:00.000Z', // 12-10 08:00
    ]);
  });

  it('includes a first dose that is one of the times', () => {
    const doses = generateDoses(fixed('2026-12-08T08:00:00-06:00', ['08:00', '20:00'], 3), MEXICO);
    expect(doses).toHaveLength(6);
    expect(doses[0]?.toISOString()).toBe('2026-12-08T14:00:00.000Z');
    expect(doses.at(-1)?.toISOString()).toBe('2026-12-11T02:00:00.000Z'); // 12-10 20:00
  });

  it('accepts times out of order and repeated', () => {
    const first = '2026-12-08T10:00:00-06:00';
    expect(generateDoses(fixed(first, ['20:00', '08:00', '20:00'], 2), MEXICO)).toEqual(
      generateDoses(fixed(first, ['08:00', '20:00'], 2), MEXICO),
    );
  });

  it('handles times around midnight', () => {
    const doses = generateDoses(fixed('2026-12-08T22:00:00-06:00', ['23:00', '00:30'], 2), MEXICO);
    expect(iso(doses)).toEqual([
      '2026-12-09T05:00:00.000Z', // 12-08 23:00
      '2026-12-09T06:30:00.000Z', // 12-09 00:30
      '2026-12-10T05:00:00.000Z', // 12-09 23:00
      '2026-12-10T06:30:00.000Z', // 12-10 00:30
    ]);
  });

  it('keeps Mexico City on -06:00 all year (no daylight saving since 2022)', () => {
    // 2026-04-05 would have been the spring-forward Sunday under the old rules.
    const doses = generateDoses(fixed('2026-04-04T12:00:00-06:00', ['02:30'], 2), MEXICO);
    expect(iso(doses)).toEqual(['2026-04-05T08:30:00.000Z', '2026-04-06T08:30:00.000Z']);
  });

  it('keeps the wall-clock time across spring forward and moves a skipped time ahead', () => {
    // New York, 2026-03-08: 02:00 EST jumps to 03:00 EDT.
    const doses = generateDoses(
      fixed('2026-03-07T12:00:00-05:00', ['02:30', '08:00'], 2),
      NEW_YORK,
    );
    expect(iso(doses)).toEqual([
      '2026-03-08T07:30:00.000Z', // 02:30 does not exist: 03:30 EDT
      '2026-03-08T12:00:00.000Z', // 08:00 EDT
      '2026-03-09T06:30:00.000Z', // 02:30 EDT
      '2026-03-09T12:00:00.000Z', // 08:00 EDT
    ]);
  });

  it('takes the first occurrence of a time repeated by fall back', () => {
    // New York, 2026-11-01: 02:00 EDT goes back to 01:00 EST, so 01:30 happens twice.
    const doses = generateDoses(fixed('2026-10-31T12:00:00-04:00', ['01:30'], 2), NEW_YORK);
    expect(iso(doses)).toEqual([
      '2026-11-01T05:30:00.000Z', // 01:30 EDT, the first one
      '2026-11-02T06:30:00.000Z', // 01:30 EST
    ]);
  });

  it('handles both clock changes in Madrid', () => {
    expect(iso(generateDoses(fixed('2026-03-29T00:00:00+01:00', ['02:30'], 1), MADRID))).toEqual([
      '2026-03-29T01:30:00.000Z', // 02:30 does not exist: 03:30 CEST
    ]);
    expect(iso(generateDoses(fixed('2026-10-25T00:00:00+02:00', ['02:30'], 1), MADRID))).toEqual([
      '2026-10-25T00:30:00.000Z', // the first 02:30, still CEST
    ]);
  });

  it('makes one dose of two times that a clock change puts at the same instant', () => {
    const doses = generateDoses(
      fixed('2026-03-08T00:00:00-05:00', ['02:30', '03:30'], 1),
      NEW_YORK,
    );
    expect(iso(doses)).toEqual(['2026-03-08T07:30:00.000Z']);
  });

  it('measures the window in local days across a clock change', () => {
    const doses = generateDoses(fixed('2026-03-07T08:00:00-05:00', ['08:00'], 2), NEW_YORK);
    expect(iso(doses)).toEqual(['2026-03-07T13:00:00.000Z', '2026-03-08T12:00:00.000Z']);
  });

  it.each([
    ['no times', []],
    ['a malformed time', ['8:00']],
  ])('rejects %s', (_case, times) => {
    expect(() => generateDoses(fixed('2026-12-08T08:00:00Z', times, 1), 'UTC')).toThrow(RangeError);
  });

  it('rejects a schedule without fixedTimes', () => {
    const schedule: ScheduleInput = {
      scheduleMode: 'FIXED_TIMES',
      firstDoseAt: new Date('2026-12-08T08:00:00Z'),
      durationDays: 1,
    };
    expect(() => generateDoses(schedule, 'UTC')).toThrow('needs fixedTimes');
  });
});

describe('computeEndAt', () => {
  it('is the latest dose of all medications', () => {
    const a = generateDoses(interval('2026-12-08T08:00:00-06:00', 8, 7), MEXICO);
    const b = generateDoses(fixed('2026-12-08T08:00:00-06:00', ['08:00', '20:00'], 10), MEXICO);
    expect(computeEndAt([...a, ...b])?.toISOString()).toBe('2026-12-18T02:00:00.000Z');
    expect(computeEndAt([...b, ...a])).toEqual(computeEndAt([...a, ...b]));
  });

  it('is null without doses', () => {
    expect(computeEndAt([])).toBeNull();
  });
});
