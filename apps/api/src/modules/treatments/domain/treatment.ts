import {
  DoseStatus,
  LATE_NOTIFICATION_MINUTES,
  type ScheduleMode,
  type TreatmentStatus,
} from '@meditorio/contracts';

/** What a medication is and when it is taken: what the user writes in the form. */
export interface MedicationPlan {
  readonly name: string;
  readonly dosage: string;
  readonly instructions: string | null;
  readonly scheduleMode: ScheduleMode;
  readonly firstDoseAt: Date;
  readonly durationDays: number;
  readonly intervalHours: number | null;
  /** Local `HH:mm` times, sorted, for FIXED_TIMES; empty otherwise. */
  readonly fixedTimes: readonly string[];
}

export interface Medication extends MedicationPlan {
  readonly id: string;
  /** Set when an edit removed it: it stays for its history. */
  readonly endedAt: Date | null;
}

export interface Treatment {
  readonly id: string;
  readonly patientUserId: string;
  readonly diagnosisName: string;
  readonly notes: string | null;
  readonly startAt: Date;
  readonly endAt: Date;
  readonly status: TreatmentStatus;
}

/** How many doses are in each state. */
export interface DoseCounts {
  readonly total: number;
  readonly taken: number;
  readonly skipped: number;
  readonly missed: number;
  /** Pending or snoozed. */
  readonly open: number;
}

export interface TreatmentSummary extends Treatment {
  readonly counts: DoseCounts;
}

export interface TreatmentDetail extends TreatmentSummary {
  readonly medications: readonly (Medication & { readonly counts: DoseCounts })[];
}

/** A dose to store; it is born PENDING. */
export interface NewDose {
  readonly scheduledAt: Date;
  /** When the scheduler first notifies it; null keeps a dose long past silent. */
  readonly nextNotifyAt: Date | null;
}

export interface NewMedication extends MedicationPlan {
  readonly doses: readonly NewDose[];
}

export interface NewTreatment {
  readonly userId: string;
  readonly diagnosisName: string;
  readonly notes: string | null;
  readonly startAt: Date;
  readonly endAt: Date;
  readonly medications: readonly NewMedication[];
}

/** A stored dose, as an edit needs it. */
export interface StoredDose {
  readonly id: string;
  readonly scheduledAt: Date;
  readonly status: DoseStatus;
}

/** A treatment about to be edited, with its current medications and their doses. */
export interface EditableTreatment {
  readonly treatment: Treatment;
  /** Only those not ended. */
  readonly medications: readonly (Medication & { readonly doses: readonly StoredDose[] })[];
}

export interface TreatmentDetails {
  readonly diagnosisName: string;
  readonly notes: string | null;
  readonly startAt: Date;
}

/** Every write an edit makes, applied in one transaction. */
export interface TreatmentEdit {
  readonly details: TreatmentDetails;
  /** Medications kept, maybe with a new plan. */
  readonly update: readonly {
    readonly id: string;
    readonly plan: MedicationPlan;
    readonly removeDoseIds: readonly string[];
    readonly createDoses: readonly NewDose[];
  }[];
  readonly add: readonly NewMedication[];
  /** Removed medications with history: they get `endedAt`; their open doses go. */
  readonly end: readonly {
    readonly id: string;
    /** Future open doses: deleted. */
    readonly removeDoseIds: readonly string[];
    /** Open doses already due: skipped, so they stop asking. */
    readonly skipDoseIds: readonly string[];
  }[];
  /** Removed medications without history: deleted with their doses. */
  readonly drop: readonly string[];
}

export interface TreatmentRepository {
  create(treatment: NewTreatment): Promise<string>;
  findDetail(userId: string, id: string): Promise<TreatmentDetail | null>;
  list(userId: string, status?: TreatmentStatus): Promise<TreatmentSummary[]>;
  /**
   * Reads the treatment with its row locked, asks `plan` what to change and applies it in the
   * same transaction, then sets `endAt` to its last dose. An error thrown by `plan` rolls
   * everything back. False when the user has no such treatment.
   */
  edit(
    userId: string,
    id: string,
    plan: (current: EditableTreatment) => TreatmentEdit,
    now: Date,
  ): Promise<boolean>;
  /**
   * Cancels an ACTIVE treatment and skips every open dose. Returns the status the treatment
   * had, or null when the user has no such treatment.
   */
  cancel(userId: string, id: string, now: Date): Promise<TreatmentStatus | null>;
  /** Deletes the treatment with its medications and doses. False when the user has no such one. */
  delete(userId: string, id: string): Promise<boolean>;
}

export const TREATMENT_REPOSITORY = Symbol('TreatmentRepository');

const LATE_MS = LATE_NOTIFICATION_MINUTES * 60_000;

/**
 * A dose created already this late (a treatment started days ago) is never notified: it
 * would arrive as a pile of late notifications at once. It still shows in the app.
 */
export function initialNotifyAt(scheduledAt: Date, now: Date): Date | null {
  return scheduledAt.getTime() > now.getTime() - LATE_MS ? scheduledAt : null;
}

export const RESOLVED_STATUSES: readonly DoseStatus[] = [
  DoseStatus.TAKEN,
  DoseStatus.SKIPPED,
  DoseStatus.MISSED,
];

const NO_DOSES: DoseCounts = { total: 0, taken: 0, skipped: 0, missed: 0, open: 0 };

/** Adds up `[status, how many]` pairs. */
export function tallyDoses(entries: Iterable<readonly [DoseStatus, number]>): DoseCounts {
  const counts = { ...NO_DOSES };
  for (const [status, count] of entries) {
    counts.total += count;
    if (status === DoseStatus.TAKEN) counts.taken += count;
    else if (status === DoseStatus.SKIPPED) counts.skipped += count;
    else if (status === DoseStatus.MISSED) counts.missed += count;
    else counts.open += count;
  }
  return counts;
}

/** Progress, as SPEC.md §7 shows it: taken over all doses, 0–100, rounded down. */
export function progressPercent(counts: DoseCounts): number {
  return counts.total === 0 ? 0 : Math.floor((counts.taken * 100) / counts.total);
}
