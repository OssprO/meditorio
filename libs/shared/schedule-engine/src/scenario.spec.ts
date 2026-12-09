import { describe, expect, it } from 'vitest';
import { computeEndAt, generateDoses, type ScheduleInput } from './generate.js';

describe('a treatment with five mixed medications', () => {
  const zone = 'America/Mexico_City';
  const at = (local: string) => new Date(`${local}-06:00`);
  const medications: [string, ScheduleInput, number][] = [
    [
      'amoxicillin every 8 h, 7 days',
      {
        scheduleMode: 'INTERVAL',
        firstDoseAt: at('2026-12-08T08:00:00'),
        intervalHours: 8,
        durationDays: 7,
      },
      21,
    ],
    [
      'ibuprofen every 6 h, 3 days',
      {
        scheduleMode: 'INTERVAL',
        firstDoseAt: at('2026-12-08T09:30:00'),
        intervalHours: 6,
        durationDays: 3,
      },
      12,
    ],
    [
      'paracetamol every 5 h, 2 days',
      {
        scheduleMode: 'INTERVAL',
        firstDoseAt: at('2026-12-08T10:00:00'),
        intervalHours: 5,
        durationDays: 2,
      },
      10,
    ],
    [
      'omeprazole at 07:00, 14 days',
      {
        scheduleMode: 'FIXED_TIMES',
        firstDoseAt: at('2026-12-08T07:00:00'),
        fixedTimes: ['07:00'],
        durationDays: 14,
      },
      14,
    ],
    [
      'loratadine at 09:00 and 21:00, 10 days',
      {
        scheduleMode: 'FIXED_TIMES',
        firstDoseAt: at('2026-12-08T12:00:00'),
        fixedTimes: ['21:00', '09:00'],
        durationDays: 10,
      },
      20,
    ],
  ];

  it.each(medications)('%s', (_name, schedule, count) => {
    expect(generateDoses(schedule, zone)).toHaveLength(count);
  });

  it('has 77 doses and ends with the last omeprazole', () => {
    const all = medications.flatMap(([, schedule]) => generateDoses(schedule, zone));
    expect(all).toHaveLength(77);
    expect(computeEndAt(all)?.toISOString()).toBe('2026-12-21T13:00:00.000Z'); // 12-21 07:00
  });
});
