import { DoseStatus } from '@meditorio/contracts';

/** A dose already stored for the medication being edited. */
export interface ExistingDose {
  readonly id: string;
  readonly scheduledAt: Date;
  readonly status: DoseStatus;
}

/** What an edit does to one medication's doses. */
export interface DosePlanDiff {
  /** Ids of the doses that stay as they are, history included. */
  readonly keep: string[];
  /** Ids of future doses no longer in the plan. */
  readonly remove: string[];
  /** Future instants of the new plan that no dose covers yet. */
  readonly create: Date[];
}

const OPEN: readonly DoseStatus[] = [DoseStatus.PENDING, DoseStatus.SNOOZED];

/**
 * Applies a new plan to a medication without touching its history (PLAN.md §0):
 *
 * - Taken, skipped and missed doses always stay, wherever they fall.
 * - So do open doses already due (`scheduledAt <= now`): the user may still resolve them.
 * - A future open dose stays if the plan still has its instant, snooze included; otherwise it
 *   goes.
 * - The plan's future instants that no dose covers are created. Past ones are not: they
 *   would arrive as overdue the moment they are saved.
 *
 * To remove a medication, pass an empty plan.
 */
export function diffForEdit(
  existing: readonly ExistingDose[],
  planned: readonly Date[],
  now: Date,
): DosePlanDiff {
  const pending = new Map(planned.map((at) => [at.getTime(), at]));
  const keep: string[] = [];
  const remove: string[] = [];

  for (const dose of existing) {
    const at = dose.scheduledAt.getTime();
    const isFutureOpen = OPEN.includes(dose.status) && at > now.getTime();
    if (isFutureOpen && !pending.has(at)) {
      remove.push(dose.id);
    } else {
      keep.push(dose.id);
    }
    pending.delete(at);
  }

  const create = [...pending.values()]
    .filter((at) => at > now)
    .sort((a, b) => a.getTime() - b.getTime());
  return { keep, remove, create };
}
