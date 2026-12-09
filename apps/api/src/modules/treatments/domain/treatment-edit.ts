import { type DoseStatus, OPEN_DOSE_STATUSES, TreatmentStatus } from '@meditorio/contracts';
import { diffForEdit } from '@meditorio/schedule-engine';
import { ConflictError, RequestValidationError } from '../../../shared/errors.js';
import {
  type EditableTreatment,
  initialNotifyAt,
  type MedicationPlan,
  type NewDose,
  RESOLVED_STATUSES,
  type TreatmentDetails,
  type TreatmentEdit,
} from './treatment.js';

/** A new treatment (`POST /treatments`). */
export interface NewTreatmentInput {
  readonly details: TreatmentDetails;
  readonly medications: readonly MedicationPlan[];
}

/** The treatment as the user wants it from now on (`PATCH /treatments/:id`). */
export interface TreatmentInput extends NewTreatmentInput {
  /** With `id`: one of the treatment's medications, changed. Without: a new one. */
  readonly medications: readonly (MedicationPlan & { readonly id?: string | undefined })[];
}

/** The dose instants of a plan, in the user's time zone. */
export type DosePlanner = (plan: MedicationPlan) => Date[];

/**
 * Turns an edit into writes without touching history (PLAN.md §0): only future open doses
 * change, taken, skipped and missed ones always stay, and nothing is created in the past.
 */
export function planTreatmentEdit(
  current: EditableTreatment,
  input: TreatmentInput,
  dosesOf: DosePlanner,
  now: Date,
): TreatmentEdit {
  if (current.treatment.status !== TreatmentStatus.ACTIVE) {
    throw new ConflictError('TREATMENT_NOT_ACTIVE', 'Only an active treatment can be edited');
  }
  const stored = new Map(current.medications.map((medication) => [medication.id, medication]));
  const unknown = input.medications.flatMap((medication, index) =>
    medication.id !== undefined && !stored.has(medication.id) ? [index] : [],
  );
  if (unknown.length > 0) {
    throw new RequestValidationError(
      unknown.map((index) => ({
        path: `medications.${index}.id`,
        message: 'Not a current medication of this treatment',
      })),
    );
  }

  const toNewDoses = (instants: readonly Date[]): NewDose[] =>
    instants.map((scheduledAt) => ({
      scheduledAt,
      nextNotifyAt: initialNotifyAt(scheduledAt, now),
    }));

  const edit: {
    update: TreatmentEdit['update'][number][];
    add: TreatmentEdit['add'][number][];
    end: TreatmentEdit['end'][number][];
    drop: string[];
  } = { update: [], add: [], end: [], drop: [] };

  const kept = new Set<string>();
  for (const { id, ...plan } of input.medications) {
    const existing = id === undefined ? undefined : stored.get(id);
    const diff = diffForEdit(existing?.doses ?? [], dosesOf(plan), now);
    if (existing) {
      kept.add(existing.id);
      edit.update.push({
        id: existing.id,
        plan,
        removeDoseIds: diff.remove,
        createDoses: toNewDoses(diff.create),
      });
    } else {
      edit.add.push({ ...plan, doses: toNewDoses(diff.create) });
    }
  }

  for (const medication of current.medications) {
    if (kept.has(medication.id)) continue;
    if (!medication.doses.some((dose) => RESOLVED_STATUSES.includes(dose.status))) {
      edit.drop.push(medication.id);
      continue;
    }
    const { remove } = diffForEdit(medication.doses, [], now);
    const removed = new Set(remove);
    edit.end.push({
      id: medication.id,
      removeDoseIds: remove,
      skipDoseIds: medication.doses
        .filter((dose) => isOpen(dose.status) && !removed.has(dose.id))
        .map((dose) => dose.id),
    });
  }

  return { details: input.details, ...edit };
}

function isOpen(status: DoseStatus): boolean {
  return OPEN_DOSE_STATUSES.includes(status);
}
