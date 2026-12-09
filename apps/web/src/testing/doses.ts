import type { DoseDto, TodayDosesResponse } from '@meditorio/contracts';

export function dose(id: string, changes: Partial<DoseDto> = {}): DoseDto {
  return {
    id,
    treatmentId: 't1',
    medicationId: `m-${id}`,
    diagnosisName: 'Gripe',
    medicationName: `Med ${id}`,
    dosage: '1 tableta',
    instructions: null,
    scheduledAt: '2026-12-08T14:00:00.000Z',
    effectiveAt: '2026-12-08T14:00:00.000Z',
    status: 'PENDING',
    snoozeCount: 0,
    resolvedAt: null,
    ...changes,
  };
}

export function today(changes: Partial<TodayDosesResponse> = {}): TodayDosesResponse {
  return {
    date: '2026-12-08',
    timezone: 'America/Mexico_City',
    dueNow: [],
    upcoming: [],
    completed: [],
    ...changes,
  };
}
