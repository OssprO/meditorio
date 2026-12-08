// Domain enums shared by the API and the web app. Plain objects plus a union type instead of
// TypeScript `enum`, so the values stay erasable and tree-shakeable. Their values match the
// Prisma enums (apps/api/prisma/schema.prisma) one to one.

export const TreatmentStatus = {
  ACTIVE: 'ACTIVE',
  COMPLETED: 'COMPLETED',
  CANCELLED: 'CANCELLED',
} as const;
export type TreatmentStatus = (typeof TreatmentStatus)[keyof typeof TreatmentStatus];

export const ScheduleMode = {
  /** Every `intervalHours` hours from the first dose. */
  INTERVAL: 'INTERVAL',
  /** At given local times of the day ("08:00", "16:00"…). */
  FIXED_TIMES: 'FIXED_TIMES',
} as const;
export type ScheduleMode = (typeof ScheduleMode)[keyof typeof ScheduleMode];

export const DoseStatus = {
  PENDING: 'PENDING',
  SNOOZED: 'SNOOZED',
  TAKEN: 'TAKEN',
  /** Skipped on purpose by the user. */
  SKIPPED: 'SKIPPED',
  /** Never resolved: the system gave up on it (PLAN.md §0). */
  MISSED: 'MISSED',
} as const;
export type DoseStatus = (typeof DoseStatus)[keyof typeof DoseStatus];

/** Doses still waiting for the user: the scheduler notifies these. */
export const OPEN_DOSE_STATUSES: readonly DoseStatus[] = [DoseStatus.PENDING, DoseStatus.SNOOZED];
