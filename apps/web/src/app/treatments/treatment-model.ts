import {
  MAX_DOSES_PER_MEDICATION,
  ScheduleMode,
  scheduledDoseCount,
  type TreatmentDto,
  type UpdateTreatmentRequest,
} from '@meditorio/contracts';
import { generateDoses } from '@meditorio/schedule-engine';
import { nowLocalInput, toInstant, toLocalInput } from '../core/time';

// The form behind «Nuevo / Editar tratamiento», as plain data: what the inputs hold (local
// times without an offset), how it becomes a request, and the schedule it makes.

export interface MedicationModel {
  /** Set when editing one of the treatment's current medications. */
  id: string | null;
  name: string;
  dosage: string;
  instructions: string;
  scheduleMode: ScheduleMode;
  intervalHours: number;
  fixedTimes: string[];
  durationDays: number;
  /** `datetime-local` in the user's zone; empty means «when the treatment starts». */
  firstDose: string;
}

export interface TreatmentModel {
  diagnosisName: string;
  notes: string;
  /** `datetime-local` in the user's zone. */
  start: string;
  medications: MedicationModel[];
}

export function emptyMedication(firstDose = ''): MedicationModel {
  return {
    id: null,
    name: '',
    dosage: '',
    instructions: '',
    scheduleMode: ScheduleMode.INTERVAL,
    intervalHours: 8,
    fixedTimes: [],
    durationDays: 7,
    firstDose,
  };
}

/** A new treatment starts now, with one medication to fill in. */
export function newTreatmentModel(zone: string, now = new Date()): TreatmentModel {
  return {
    diagnosisName: '',
    notes: '',
    start: nowLocalInput(zone, now),
    medications: [emptyMedication()],
  };
}

/**
 * An existing treatment, to edit. Medications an earlier edit removed stay out: the API
 * refuses their ids (they are history now).
 */
export function modelFromTreatment(treatment: TreatmentDto, zone: string): TreatmentModel {
  return {
    diagnosisName: treatment.diagnosisName,
    notes: treatment.notes ?? '',
    start: toLocalInput(treatment.startAt, zone),
    medications: treatment.medications
      .filter((medication) => medication.endedAt === null)
      .map((medication) => ({
        id: medication.id,
        name: medication.name,
        dosage: medication.dosage,
        instructions: medication.instructions ?? '',
        scheduleMode: medication.scheduleMode,
        intervalHours: medication.intervalHours ?? 8,
        fixedTimes: [...medication.fixedTimes],
        durationDays: medication.durationDays,
        firstDose: toLocalInput(medication.firstDoseAt, zone),
      })),
  };
}

/** The doses a medication of the form makes, or null while its fields are incomplete. */
export function medicationDoses(
  medication: MedicationModel,
  start: string,
  zone: string,
): Date[] | null {
  const firstDoseAt = toInstant(medication.firstDose || start, zone);
  if (!firstDoseAt || !(medication.durationDays >= 1)) return null;
  const interval = medication.scheduleMode === ScheduleMode.INTERVAL;
  if (interval && !(Number.isInteger(medication.intervalHours) && medication.intervalHours >= 1)) {
    return null;
  }
  if (!interval && medication.fixedTimes.length === 0) return null;
  if (doseCount(medication) > MAX_DOSES_PER_MEDICATION) return null;
  try {
    return generateDoses(
      {
        scheduleMode: medication.scheduleMode,
        firstDoseAt: new Date(firstDoseAt),
        durationDays: medication.durationDays,
        intervalHours: interval ? medication.intervalHours : null,
        fixedTimes: interval ? [] : medication.fixedTimes,
      },
      zone,
    );
  } catch {
    return null;
  }
}

export function doseCount(medication: MedicationModel): number {
  return medication.scheduleMode === ScheduleMode.INTERVAL
    ? scheduledDoseCount({
        scheduleMode: ScheduleMode.INTERVAL,
        durationDays: medication.durationDays,
        intervalHours: medication.intervalHours,
      })
    : scheduledDoseCount({
        scheduleMode: ScheduleMode.FIXED_TIMES,
        durationDays: medication.durationDays,
        fixedTimes: medication.fixedTimes,
      });
}

export interface MedicationPreview {
  readonly name: string;
  readonly doses: number;
  readonly first: Date;
  readonly last: Date;
}

export interface SchedulePreview {
  readonly medications: (MedicationPreview | null)[];
  readonly total: number;
  /** The treatment's last dose: when it ends. */
  readonly endAt: Date | null;
  /** The first doses of all medications together, in order. */
  readonly next: { readonly at: Date; readonly name: string }[];
}

/** The schedule as the engine will make it, live while the user types (PLAN.md Hito 4). */
export function previewSchedule(
  model: TreatmentModel,
  zone: string,
  nextCount = 8,
): SchedulePreview {
  const all: { at: Date; name: string }[] = [];
  const medications = model.medications.map((medication, index) => {
    const doses = medicationDoses(medication, model.start, zone);
    const first = doses?.[0];
    const last = doses?.at(-1);
    if (!doses || !first || !last) return null;
    const name = medication.name.trim() || `Medicamento ${index + 1}`;
    for (const at of doses.slice(0, nextCount)) all.push({ at, name });
    return { name, doses: doses.length, first, last };
  });
  const lasts = medications.flatMap((medication) => (medication ? [medication.last] : []));
  return {
    medications,
    total: medications.reduce((sum, medication) => sum + (medication?.doses ?? 0), 0),
    endAt: lasts.length ? new Date(Math.max(...lasts.map((last) => last.getTime()))) : null,
    next: all.sort((a, b) => a.at.getTime() - b.at.getTime()).slice(0, nextCount),
  };
}

/**
 * The request for `POST /api/treatments` or `PATCH /api/treatments/:id`, with the local times
 * turned into instants in the user's zone (the phone's may differ).
 */
export function toTreatmentRequest(model: TreatmentModel, zone: string): UpdateTreatmentRequest {
  const startAt = toInstant(model.start, zone) ?? model.start;
  return {
    diagnosisName: model.diagnosisName,
    notes: model.notes,
    startAt,
    medications: model.medications.map((medication) => {
      const common = {
        ...(medication.id ? { id: medication.id } : {}),
        name: medication.name,
        dosage: medication.dosage,
        instructions: medication.instructions,
        durationDays: medication.durationDays,
        ...(medication.firstDose
          ? { firstDoseAt: toInstant(medication.firstDose, zone) ?? medication.firstDose }
          : {}),
      };
      return medication.scheduleMode === ScheduleMode.INTERVAL
        ? {
            ...common,
            scheduleMode: ScheduleMode.INTERVAL,
            intervalHours: medication.intervalHours,
          }
        : { ...common, scheduleMode: ScheduleMode.FIXED_TIMES, fixedTimes: medication.fixedTimes };
    }),
  };
}
