import { z } from 'zod';
import type { DoseStatus } from './enums.js';

// /api/doses (SPEC.md §6, PLAN.md §2.1).

/** What the user can do with a dose: in the app, all three; in a notification, take and snooze. */
export const DoseAction = {
  TAKE: 'take',
  SNOOZE: 'snooze',
  SKIP: 'skip',
} as const;
export type DoseAction = (typeof DoseAction)[keyof typeof DoseAction];

export const doseActionSchema = z.enum(DoseAction);

/** The two buttons of a notification: Chrome on Android shows at most two. */
export const NOTIFICATION_ACTIONS: readonly DoseAction[] = [DoseAction.TAKE, DoseAction.SNOOZE];

/** `GET /api/doses/:id/actions/:action?t=`: the signed link of a notification button. */
export const signedDoseActionQuerySchema = z.object({ t: z.string().min(1).max(2048) });

export interface DoseDto {
  id: string;
  treatmentId: string;
  medicationId: string;
  diagnosisName: string;
  medicationName: string;
  dosage: string;
  instructions: string | null;
  /** The original time; it never changes. */
  scheduledAt: string;
  /** When it is due: `scheduledAt`, or later after a snooze. */
  effectiveAt: string;
  status: DoseStatus;
  snoozeCount: number;
  resolvedAt: string | null;
}

/**
 * `GET /api/doses/today`: the user's local day, in order. Doses still open from before today
 * (up to 12 h back) come too, so nothing overdue hides behind midnight.
 */
export interface TodayDosesResponse {
  /** The local date, `YYYY-MM-DD`. */
  date: string;
  timezone: string;
  /** Open and already due, oldest first. */
  dueNow: DoseDto[];
  /** Open and not yet due, soonest first. */
  upcoming: DoseDto[];
  /** Taken, skipped or missed today. */
  completed: DoseDto[];
}
