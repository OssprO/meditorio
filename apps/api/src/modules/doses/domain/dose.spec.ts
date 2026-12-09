import { DoseAction, DoseStatus } from '@meditorio/contracts';
import { describe, expect, it } from 'vitest';
import { decide } from './dose.js';

const now = new Date('2026-12-08T14:05:00Z');
const due = { effectiveAt: new Date('2026-12-08T14:00:00Z'), snoozeCount: 0 };

describe('decide', () => {
  it.each([DoseStatus.PENDING, DoseStatus.SNOOZED, DoseStatus.MISSED])(
    'takes or skips a %s dose',
    (status) => {
      expect(decide({ ...due, status }, DoseAction.TAKE, now)).toEqual({
        kind: 'resolve',
        status: DoseStatus.TAKEN,
        resolvedAt: now,
      });
      expect(decide({ ...due, status }, DoseAction.SKIP, now)).toMatchObject({
        status: DoseStatus.SKIPPED,
      });
    },
  );

  it('does nothing when the dose already is as the action leaves it', () => {
    expect(decide({ ...due, status: DoseStatus.TAKEN }, DoseAction.TAKE, now)).toBeNull();
    expect(decide({ ...due, status: DoseStatus.SKIPPED }, DoseAction.SKIP, now)).toBeNull();
  });

  it('refuses to turn a taken dose into a skipped one, or the reverse', () => {
    expect(() => decide({ ...due, status: DoseStatus.TAKEN }, DoseAction.SKIP, now)).toThrow(
      expect.objectContaining({ code: 'DOSE_ALREADY_RESOLVED', status: 409 }),
    );
    expect(() => decide({ ...due, status: DoseStatus.SKIPPED }, DoseAction.TAKE, now)).toThrow(
      expect.objectContaining({ code: 'DOSE_ALREADY_RESOLVED', status: 409 }),
    );
  });

  it('snoozes a due dose for 10 minutes from now, counting it', () => {
    expect(
      decide({ ...due, status: DoseStatus.SNOOZED, snoozeCount: 1 }, DoseAction.SNOOZE, now),
    ).toEqual({
      kind: 'snooze',
      effectiveAt: new Date('2026-12-08T14:15:00Z'),
      snoozeCount: 2,
    });
  });

  it('snoozes to a whole minute, 10 minutes after the current one', () => {
    const tapped = new Date('2026-12-08T14:03:25.400Z');
    expect(decide({ ...due, status: DoseStatus.PENDING }, DoseAction.SNOOZE, tapped)).toMatchObject(
      { effectiveAt: new Date('2026-12-08T14:13:00Z') },
    );
  });

  it('only snoozes open doses that are already due', () => {
    for (const status of [DoseStatus.TAKEN, DoseStatus.SKIPPED, DoseStatus.MISSED]) {
      expect(() => decide({ ...due, status }, DoseAction.SNOOZE, now)).toThrow(
        expect.objectContaining({ code: 'DOSE_ALREADY_RESOLVED' }),
      );
    }
    const later = { ...due, status: DoseStatus.PENDING, effectiveAt: new Date(now.getTime() + 1) };
    expect(() => decide(later, DoseAction.SNOOZE, now)).toThrow(
      expect.objectContaining({ code: 'DOSE_NOT_DUE' }),
    );
  });
});
