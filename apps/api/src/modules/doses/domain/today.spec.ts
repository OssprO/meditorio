import { DoseStatus } from '@meditorio/contracts';
import { describe, expect, it } from 'vitest';
import type { Dose } from './dose.js';
import { groupToday, localDay } from './today.js';

describe('localDay', () => {
  it('is the calendar day in the user time zone', () => {
    // 03:00 UTC on the 9th is still the 8th in Mexico City (UTC-6).
    expect(localDay(new Date('2026-12-09T03:00:00Z'), 'America/Mexico_City')).toEqual({
      date: '2026-12-08',
      start: new Date('2026-12-08T06:00:00Z'),
      end: new Date('2026-12-09T06:00:00Z'),
    });
  });

  it('lasts 23 hours on the day clocks go forward', () => {
    const day = localDay(new Date('2027-03-14T15:00:00Z'), 'America/New_York');
    expect(day.end.getTime() - day.start.getTime()).toBe(23 * 3_600_000);
  });
});

describe('groupToday', () => {
  const dayStart = new Date('2026-12-08T06:00:00Z');
  const now = new Date('2026-12-08T18:00:00Z');
  let next = 0;
  const dose = (status: DoseStatus, scheduled: string, effective = scheduled): Dose => ({
    id: `d${next++}`,
    treatmentId: 't',
    medicationId: 'm',
    diagnosisName: 'x',
    medicationName: 'x',
    dosage: 'x',
    instructions: null,
    scheduledAt: new Date(scheduled),
    effectiveAt: new Date(effective),
    status,
    snoozeCount: 0,
    resolvedAt: null,
  });

  it('splits doses into due now, upcoming and completed, each in order', () => {
    const yesterdayOpen = dose(DoseStatus.PENDING, '2026-12-08T04:00:00Z');
    const snoozedPastNow = dose(DoseStatus.SNOOZED, '2026-12-08T17:50:00Z', '2026-12-08T18:05:00Z');
    const dueNow = dose(DoseStatus.PENDING, '2026-12-08T18:00:00Z');
    const evening = dose(DoseStatus.PENDING, '2026-12-08T23:00:00Z');
    const taken = dose(DoseStatus.TAKEN, '2026-12-08T12:00:00Z');
    const missed = dose(DoseStatus.MISSED, '2026-12-08T08:00:00Z');
    const takenYesterday = dose(DoseStatus.TAKEN, '2026-12-08T05:00:00Z');

    const groups = groupToday(
      [evening, taken, dueNow, snoozedPastNow, missed, yesterdayOpen, takenYesterday],
      now,
      dayStart,
    );
    expect(groups.dueNow).toEqual([yesterdayOpen, dueNow]);
    expect(groups.upcoming).toEqual([snoozedPastNow, evening]);
    expect(groups.completed).toEqual([missed, taken]);
  });
});
