import { DoseStatus, ScheduleMode, TreatmentStatus } from '@meditorio/contracts';
import { generateDoses } from '@meditorio/schedule-engine';
import { describe, expect, it } from 'vitest';
import type { EditableTreatment, MedicationPlan, StoredDose } from './treatment.js';
import { type DosePlanner, planTreatmentEdit, type TreatmentInput } from './treatment-edit.js';

const H = 3_600_000;
const start = new Date('2026-12-08T08:00:00Z');
const now = new Date('2026-12-08T20:30:00Z'); // after the 08:00, 14:00 and 20:00 doses
const dosesOf: DosePlanner = (plan) => generateDoses(plan, 'UTC');

const every6h: MedicationPlan = {
  name: 'Amoxicilina',
  dosage: '1 cápsula',
  instructions: null,
  scheduleMode: ScheduleMode.INTERVAL,
  firstDoseAt: start,
  durationDays: 2,
  intervalHours: 6,
  fixedTimes: [],
};

/** The 8 doses of `every6h`: the first two resolved, the 20:00 one still open. */
function storedDoses(): StoredDose[] {
  return dosesOf(every6h).map((scheduledAt, index) => ({
    id: `d${index}`,
    scheduledAt,
    status: index === 0 ? DoseStatus.TAKEN : index === 1 ? DoseStatus.SKIPPED : DoseStatus.PENDING,
  }));
}

function current(overrides: Partial<EditableTreatment['treatment']> = {}): EditableTreatment {
  return {
    treatment: {
      id: 't1',
      patientUserId: 'u1',
      diagnosisName: 'Faringitis',
      notes: null,
      startAt: start,
      endAt: new Date(start.getTime() + 42 * H),
      status: TreatmentStatus.ACTIVE,
      ...overrides,
    },
    medications: [{ ...every6h, id: 'm1', endedAt: null, doses: storedDoses() }],
  };
}

const details = { diagnosisName: 'Faringitis aguda', notes: 'Con agua', startAt: start };
const input = (medications: TreatmentInput['medications']): TreatmentInput => ({
  details,
  medications,
});

describe('planTreatmentEdit', () => {
  it('only edits an active treatment', () => {
    for (const status of [TreatmentStatus.COMPLETED, TreatmentStatus.CANCELLED]) {
      expect(() =>
        planTreatmentEdit(current({ status }), input([{ ...every6h, id: 'm1' }]), dosesOf, now),
      ).toThrow(expect.objectContaining({ code: 'TREATMENT_NOT_ACTIVE', status: 409 }));
    }
  });

  it('refuses ids that are not current medications of the treatment', () => {
    expect(() =>
      planTreatmentEdit(current(), input([{ ...every6h, id: 'other' }]), dosesOf, now),
    ).toThrow(
      expect.objectContaining({
        code: 'VALIDATION_FAILED',
        errors: [
          { path: 'medications.0.id', message: 'Not a current medication of this treatment' },
        ],
      }),
    );
  });

  it('changes nothing when the plan stays the same', () => {
    const edit = planTreatmentEdit(current(), input([{ ...every6h, id: 'm1' }]), dosesOf, now);
    expect(edit.details).toBe(details);
    expect(edit.update).toEqual([{ id: 'm1', plan: every6h, removeDoseIds: [], createDoses: [] }]);
    expect(edit).toMatchObject({ add: [], end: [], drop: [] });
  });

  it('replaces only the future open doses of a changed plan', () => {
    const every8h = { ...every6h, intervalHours: 8 };
    const [update] = planTreatmentEdit(
      current(),
      input([{ ...every8h, id: 'm1' }]),
      dosesOf,
      now,
    ).update;

    // The future doses not in the new plan go: 02:00, 14:00 and 20:00 of the 9th and 02:00
    // of the 10th. 08:00 of the 9th is in both plans and stays; the past ones stay too.
    expect(update?.removeDoseIds).toEqual(['d3', 'd5', 'd6', 'd7']);
    // Every 8 h from 08:00: only the missing instants after now are created, notified on time.
    expect(update?.createDoses).toEqual(
      ['2026-12-09T00:00:00Z', '2026-12-09T16:00:00Z', '2026-12-10T00:00:00Z'].map((iso) => ({
        scheduledAt: new Date(iso),
        nextNotifyAt: new Date(iso),
      })),
    );
  });

  it('adds new medications with their future doses only', () => {
    const added = { ...every6h, name: 'Ibuprofeno', durationDays: 1 };
    const edit = planTreatmentEdit(
      current(),
      input([{ ...every6h, id: 'm1' }, added]),
      dosesOf,
      now,
    );
    expect(edit.add).toEqual([
      {
        ...added,
        doses: [
          {
            scheduledAt: new Date('2026-12-09T02:00:00Z'),
            nextNotifyAt: new Date('2026-12-09T02:00:00Z'),
          },
        ],
      },
    ]);
  });

  it('ends a removed medication with history, skipping its overdue doses', () => {
    const edit = planTreatmentEdit(current(), input([{ ...every6h, name: 'Otro' }]), dosesOf, now);
    expect(edit.end).toEqual([
      { id: 'm1', removeDoseIds: ['d3', 'd4', 'd5', 'd6', 'd7'], skipDoseIds: ['d2'] },
    ]);
    expect(edit.drop).toEqual([]);
  });

  it('deletes a removed medication that has no history', () => {
    const fresh = current();
    const untouched = {
      ...fresh,
      medications: fresh.medications.map((m) => ({
        ...m,
        doses: m.doses.map((d) => ({ ...d, status: DoseStatus.PENDING })),
      })),
    };
    const edit = planTreatmentEdit(untouched, input([{ ...every6h, name: 'Otro' }]), dosesOf, now);
    expect(edit.drop).toEqual(['m1']);
    expect(edit.end).toEqual([]);
  });
});
