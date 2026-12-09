import { type MedicationDto, ScheduleMode, TreatmentStatus } from '@meditorio/contracts';

export const STATUS_LABELS: Record<TreatmentStatus, string> = {
  ACTIVE: 'Activo',
  COMPLETED: 'Terminado',
  CANCELLED: 'Cancelado',
};

export const STATUS_CLASSES: Record<TreatmentStatus, string> = {
  ACTIVE: 'bg-brand-100 text-brand-900',
  COMPLETED: 'bg-slate-200 text-slate-800',
  CANCELLED: 'bg-red-100 text-red-900',
};

export function days(count: number): string {
  return count === 1 ? '1 día' : `${count} días`;
}

/** `Cada 8 h · 7 días` or `08:00, 20:00 · 10 días`. */
export function describeSchedule(
  medication: Pick<MedicationDto, 'scheduleMode' | 'intervalHours' | 'fixedTimes' | 'durationDays'>,
): string {
  const when =
    medication.scheduleMode === ScheduleMode.INTERVAL
      ? `Cada ${medication.intervalHours ?? '?'} h`
      : medication.fixedTimes.join(', ');
  return `${when} · ${days(medication.durationDays)}`;
}

export function isActive(status: TreatmentStatus): boolean {
  return status === TreatmentStatus.ACTIVE;
}
