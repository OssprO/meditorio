import type { DoseDto, TodayDosesResponse } from '@meditorio/contracts';
import type { Today } from '../application/today-doses.js';
import type { Dose } from '../domain/dose.js';

export function toDoseDto(dose: Dose): DoseDto {
  return {
    id: dose.id,
    treatmentId: dose.treatmentId,
    medicationId: dose.medicationId,
    diagnosisName: dose.diagnosisName,
    medicationName: dose.medicationName,
    dosage: dose.dosage,
    instructions: dose.instructions,
    scheduledAt: dose.scheduledAt.toISOString(),
    effectiveAt: dose.effectiveAt.toISOString(),
    status: dose.status,
    snoozeCount: dose.snoozeCount,
    resolvedAt: dose.resolvedAt?.toISOString() ?? null,
  };
}

export function toTodayResponse(today: Today): TodayDosesResponse {
  return {
    date: today.day.date,
    timezone: today.timeZone,
    dueNow: today.dueNow.map(toDoseDto),
    upcoming: today.upcoming.map(toDoseDto),
    completed: today.completed.map(toDoseDto),
  };
}
