import { describe, expect, it } from 'vitest';
import { diffForEdit, type ExistingDose } from './diff.js';
import { generateDoses } from './generate.js';

const ZONE = 'America/Mexico_City';
const first = new Date('2026-12-08T08:00:00-06:00');
const plan = (intervalHours: number, durationDays: number, firstDoseAt = first) =>
  generateDoses({ scheduleMode: 'INTERVAL', firstDoseAt, intervalHours, durationDays }, ZONE);

/** Stored doses for a plan, all PENDING unless `statuses` says otherwise (by index). */
function stored(instants: Date[], statuses: Record<number, ExistingDose['status']> = {}) {
  return instants.map((scheduledAt, i) => ({
    id: `d${i}`,
    scheduledAt,
    status: statuses[i] ?? 'PENDING',
  }));
}

/** Two days into a 7-day, every-8-h treatment (doses 0–5 are due). */
const now = new Date('2026-12-10T07:00:00-06:00');

describe('diffForEdit', () => {
  it('changes nothing when the plan is the same, snoozes and late doses included', () => {
    // Snoozing or taking a dose late changes effectiveAt and resolvedAt, never scheduledAt,
    // so no other dose moves (PLAN.md §2.3).
    const existing = stored(plan(8, 7), { 0: 'TAKEN', 1: 'TAKEN', 4: 'SNOOZED', 7: 'SNOOZED' });
    expect(diffForEdit(existing, plan(8, 7), now)).toEqual({
      keep: existing.map((dose) => dose.id),
      remove: [],
      create: [],
    });
  });

  it('removes only the future open doses when the treatment gets shorter', () => {
    const existing = stored(plan(8, 7), { 0: 'TAKEN', 1: 'SKIPPED', 2: 'MISSED' });
    const diff = diffForEdit(existing, plan(8, 3), now);
    expect(diff.remove).toEqual([
      'd9',
      'd10',
      'd11',
      'd12',
      'd13',
      'd14',
      'd15',
      'd16',
      'd17',
      'd18',
      'd19',
      'd20',
    ]);
    expect(diff.keep).toHaveLength(9);
    expect(diff.create).toEqual([]);
  });

  it('creates the new future doses when the treatment gets longer', () => {
    const diff = diffForEdit(stored(plan(8, 7)), plan(8, 8), now);
    expect(diff.remove).toEqual([]);
    expect(diff.create.map((at) => at.toISOString())).toEqual([
      '2026-12-15T14:00:00.000Z',
      '2026-12-15T22:00:00.000Z',
      '2026-12-16T06:00:00.000Z',
    ]);
  });

  it('never creates doses in the past', () => {
    // Moving the first dose one hour earlier: the past instants of the new plan are skipped.
    const earlier = new Date(first.getTime() - 3_600_000);
    const diff = diffForEdit(stored(plan(8, 7)), plan(8, 7, earlier), now);
    expect(diff.create.every((at) => at > now)).toBe(true);
    // Its 7th instant (12-10 07:00) is exactly `now`: due already, so not created either.
    expect(diff.create).toHaveLength(14);
    // Doses 0–5 are due, so they stay; 6–20 are replaced.
    expect(diff.keep).toEqual(['d0', 'd1', 'd2', 'd3', 'd4', 'd5']);
    expect(diff.remove).toHaveLength(15);
  });

  it('keeps an overdue open dose even if the new plan drops it', () => {
    const existing = stored(plan(8, 7), { 5: 'SNOOZED' });
    const diff = diffForEdit(existing, plan(12, 7), now);
    for (const id of ['d0', 'd1', 'd2', 'd3', 'd4', 'd5']) expect(diff.keep).toContain(id);
  });

  it('keeps a future snoozed dose the plan still has, and removes one it no longer has', () => {
    const doses = plan(8, 7);
    const existing = stored(doses, { 6: 'SNOOZED' });
    expect(diffForEdit(existing, doses, now).keep).toContain('d6');
    expect(diffForEdit(existing, [], now).remove).toContain('d6');
  });

  it('keeps future resolved doses whatever the plan says', () => {
    const existing = stored(plan(8, 7), { 6: 'TAKEN', 7: 'SKIPPED', 8: 'MISSED' });
    const diff = diffForEdit(existing, [], now);
    expect(diff.keep).toEqual(['d0', 'd1', 'd2', 'd3', 'd4', 'd5', 'd6', 'd7', 'd8']);
    expect(diff.remove).toHaveLength(12);
    expect(diff.create).toEqual([]);
  });

  it('switches from every 8 h to every 12 h keeping the instants both plans share', () => {
    const diff = diffForEdit(stored(plan(8, 7)), plan(12, 7), now);
    // The 12-h plan's future instants: 12-10 08:00 (shared with 8-h dose 6)… through 12-14 20:00.
    expect(diff.keep).toContain('d6');
    expect(diff.create.map((at) => at.toISOString())).not.toContain('2026-12-10T14:00:00.000Z');
    const kept = new Set(diff.keep);
    const futureKept = stored(plan(8, 7)).filter((d) => d.scheduledAt > now && kept.has(d.id));
    expect(futureKept.length + diff.create.length).toBe(
      plan(12, 7).filter((at) => at > now).length,
    );
  });
});
