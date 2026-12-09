import { DoseStatus } from '@meditorio/contracts';
import { describe, expect, it } from 'vitest';
import { initialNotifyAt, progressPercent, tallyDoses } from './treatment.js';

const now = new Date('2026-12-08T12:00:00Z');
const minutesAgo = (minutes: number) => new Date(now.getTime() - minutes * 60_000);

describe('initialNotifyAt', () => {
  it('notifies future doses and those up to 15 minutes late', () => {
    const future = new Date('2026-12-08T14:00:00Z');
    expect(initialNotifyAt(future, now)).toEqual(future);
    expect(initialNotifyAt(minutesAgo(14), now)).toEqual(minutesAgo(14));
  });

  it('keeps older doses silent', () => {
    expect(initialNotifyAt(minutesAgo(15), now)).toBeNull();
    expect(initialNotifyAt(minutesAgo(60 * 48), now)).toBeNull();
  });
});

describe('tallyDoses and progressPercent', () => {
  it('counts each state and the progress, rounded down', () => {
    const counts = tallyDoses([
      [DoseStatus.TAKEN, 2],
      [DoseStatus.SKIPPED, 1],
      [DoseStatus.MISSED, 1],
      [DoseStatus.PENDING, 1],
      [DoseStatus.SNOOZED, 1],
    ]);
    expect(counts).toEqual({ total: 6, taken: 2, skipped: 1, missed: 1, open: 2 });
    expect(progressPercent(counts)).toBe(33);
  });

  it('is 0 % without doses', () => {
    expect(progressPercent(tallyDoses([]))).toBe(0);
  });
});
