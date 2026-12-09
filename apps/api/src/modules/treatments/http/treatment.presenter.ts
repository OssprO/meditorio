import type {
  CreateTreatmentCommand,
  MedicationDto,
  ProgressDto,
  TreatmentDto,
  TreatmentSummaryDto,
  UpdateTreatmentCommand,
} from '@meditorio/contracts';
import {
  type DoseCounts,
  type Medication,
  progressPercent,
  type TreatmentDetail,
  type TreatmentSummary,
} from '../domain/treatment.js';
import type { TreatmentInput } from '../domain/treatment-edit.js';

/** The validated request, with instants as Dates. */
export function toTreatmentInput(
  command: CreateTreatmentCommand | UpdateTreatmentCommand,
): TreatmentInput {
  return {
    details: {
      diagnosisName: command.diagnosisName,
      notes: command.notes,
      startAt: new Date(command.startAt),
    },
    medications: command.medications.map((medication) => ({
      ...('id' in medication && medication.id !== undefined && { id: medication.id }),
      name: medication.name,
      dosage: medication.dosage,
      instructions: medication.instructions,
      scheduleMode: medication.scheduleMode,
      firstDoseAt: new Date(medication.firstDoseAt),
      durationDays: medication.durationDays,
      intervalHours: medication.scheduleMode === 'INTERVAL' ? medication.intervalHours : null,
      fixedTimes: medication.scheduleMode === 'FIXED_TIMES' ? medication.fixedTimes : [],
    })),
  };
}

export function toProgressDto(counts: DoseCounts): ProgressDto {
  return { ...counts, percent: progressPercent(counts) };
}

export function toTreatmentSummaryDto(treatment: TreatmentSummary): TreatmentSummaryDto {
  return {
    id: treatment.id,
    diagnosisName: treatment.diagnosisName,
    notes: treatment.notes,
    startAt: treatment.startAt.toISOString(),
    endAt: treatment.endAt.toISOString(),
    status: treatment.status,
    progress: toProgressDto(treatment.counts),
  };
}

export function toTreatmentDto(treatment: TreatmentDetail): TreatmentDto {
  return {
    ...toTreatmentSummaryDto(treatment),
    medications: treatment.medications.map(toMedicationDto),
  };
}

function toMedicationDto(medication: Medication & { counts: DoseCounts }): MedicationDto {
  return {
    id: medication.id,
    name: medication.name,
    dosage: medication.dosage,
    instructions: medication.instructions,
    scheduleMode: medication.scheduleMode,
    firstDoseAt: medication.firstDoseAt.toISOString(),
    durationDays: medication.durationDays,
    intervalHours: medication.intervalHours,
    fixedTimes: [...medication.fixedTimes],
    endedAt: medication.endedAt?.toISOString() ?? null,
    progress: toProgressDto(medication.counts),
  };
}
