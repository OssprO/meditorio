import { DoseAction, DoseStatus, OPEN_DOSE_STATUSES, SNOOZE_MINUTES } from '@meditorio/contracts';
import { ConflictError } from '../../../shared/errors.js';

/** A dose with what the app shows about it. */
export interface Dose {
  readonly id: string;
  readonly treatmentId: string;
  readonly medicationId: string;
  readonly diagnosisName: string;
  readonly medicationName: string;
  readonly dosage: string;
  readonly instructions: string | null;
  /** The original time: never changes. */
  readonly scheduledAt: Date;
  /** When it is due: `scheduledAt`, or later after a snooze. */
  readonly effectiveAt: Date;
  readonly status: DoseStatus;
  readonly snoozeCount: number;
  readonly resolvedAt: Date | null;
}

/** What an action does to a dose. Other doses are never touched (SPEC.md §3.3). */
export type DoseChange =
  | {
      readonly kind: 'resolve';
      readonly status: typeof DoseStatus.TAKEN | typeof DoseStatus.SKIPPED;
      readonly resolvedAt: Date;
    }
  | {
      /** Due again in 10 minutes, with its reminders counted from 0. */
      readonly kind: 'snooze';
      readonly effectiveAt: Date;
      readonly snoozeCount: number;
    };

/** The state an update expects, so two concurrent actions cannot both apply. */
export type DoseVersion = Pick<Dose, 'status' | 'effectiveAt'>;

export interface DoseRepository {
  /** Null when the user has no such dose. */
  findOwned(userId: string, id: string): Promise<Dose | null>;
  /** Applies `change` only if the dose is still at `expected`; false if it moved. */
  apply(id: string, expected: DoseVersion, change: DoseChange): Promise<boolean>;
  /**
   * The user's doses scheduled in `[from, to)`, plus those still open since `openSince`.
   * Cancelled treatments are left out.
   */
  listForDay(userId: string, from: Date, to: Date, openSince: Date): Promise<Dose[]>;
}

export const DOSE_REPOSITORY = Symbol('DoseRepository');

const MINUTE_MS = 60_000;
const SNOOZE_MS = SNOOZE_MINUTES * MINUTE_MS;

/** Drops seconds: doses, snoozes and reminders fall on whole minutes, as the scheduler runs. */
export function startOfMinute(at: Date): Date {
  return new Date(Math.floor(at.getTime() / MINUTE_MS) * MINUTE_MS);
}

/**
 * The dose state machine (PLAN.md §2):
 *
 * - take / skip: from pending, snoozed or missed (the user may record a missed dose late).
 *   Repeating the action changes nothing; taking a skipped dose, or the reverse, is refused.
 * - snooze: only an open dose that is already due. It is due again 10 minutes after the
 *   current minute (14:03:25 → 14:13:00), so the scheduler, which runs at second 0, sends it
 *   on that exact minute.
 *
 * Null means nothing to do: the dose is already as the action leaves it.
 */
export function decide(
  dose: Pick<Dose, 'status' | 'effectiveAt' | 'snoozeCount'>,
  action: DoseAction,
  now: Date,
): DoseChange | null {
  switch (action) {
    case DoseAction.TAKE:
      return resolve(dose.status, DoseStatus.TAKEN, now);
    case DoseAction.SKIP:
      return resolve(dose.status, DoseStatus.SKIPPED, now);
    case DoseAction.SNOOZE:
      if (!isOpen(dose.status)) throw alreadyResolved();
      if (dose.effectiveAt.getTime() > now.getTime()) {
        throw new ConflictError('DOSE_NOT_DUE', 'Only a dose already due can be snoozed');
      }
      return {
        kind: 'snooze',
        effectiveAt: new Date(startOfMinute(now).getTime() + SNOOZE_MS),
        snoozeCount: dose.snoozeCount + 1,
      };
  }
}

/** Taking a taken dose, or skipping a skipped one: already done. */
export function isDoneBy(status: DoseStatus, action: DoseAction): boolean {
  return (
    (action === DoseAction.TAKE && status === DoseStatus.TAKEN) ||
    (action === DoseAction.SKIP && status === DoseStatus.SKIPPED)
  );
}

/** Pending or snoozed: still waiting for the user. */
export function isOpen(status: DoseStatus): boolean {
  return OPEN_DOSE_STATUSES.includes(status);
}

function resolve(
  status: DoseStatus,
  target: typeof DoseStatus.TAKEN | typeof DoseStatus.SKIPPED,
  now: Date,
): DoseChange | null {
  if (status === target) return null;
  if (isOpen(status) || status === DoseStatus.MISSED) {
    return { kind: 'resolve', status: target, resolvedAt: now };
  }
  throw alreadyResolved();
}

function alreadyResolved(): ConflictError {
  return new ConflictError('DOSE_ALREADY_RESOLVED', 'The dose was already taken or skipped');
}
