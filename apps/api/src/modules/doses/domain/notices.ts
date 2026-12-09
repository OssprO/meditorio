import { DoseAction, type PushPayload } from '@meditorio/contracts';
import { DateTime } from 'luxon';

/** A dose the scheduler just claimed for a notification. */
export interface DueDose {
  readonly id: string;
  readonly userId: string;
  readonly timeZone: string;
  readonly medicationName: string;
  readonly dosage: string;
  readonly diagnosisName: string;
  readonly scheduledAt: Date;
  readonly effectiveAt: Date;
  /** The first notification since it became due (again, after a snooze). */
  readonly first: boolean;
  /** More than 15 minutes behind (the server was down): sent once as «atrasada». */
  readonly late: boolean;
}

export interface DoseDispatchRepository {
  /**
   * Atomically takes the open doses whose notification is due, records it and schedules the
   * next reminder (PLAN.md §2.3–2.4). Concurrent callers never get the same dose. Doses of
   * cancelled treatments or removed medications, and those already past saving, are left out.
   */
  claimDue(now: Date, limit: number): Promise<DueDose[]>;
  /** Open doses superseded by their medication's next dose, or 12 h old, become MISSED. */
  markMissed(now: Date): Promise<number>;
  /** Active treatments with no open dose left become COMPLETED. */
  completeFinished(now: Date): Promise<number>;
}

export const DOSE_DISPATCH_REPOSITORY = Symbol('DoseDispatchRepository');

/** The signed links behind the notification's buttons. */
export type ActionLinks = Readonly<
  Record<typeof DoseAction.TAKE | typeof DoseAction.SNOOZE, string>
>;

export function actionLinkPath(doseId: string, action: DoseAction, token: string): string {
  return `/api/doses/${doseId}/actions/${action}?t=${encodeURIComponent(token)}`;
}

/** The push message of a dose, in the shape Angular's service worker shows (SPEC.md §5). */
export function doseNotice(dose: DueDose, links: ActionLinks): PushPayload {
  const time = DateTime.fromJSDate(dose.scheduledAt, { zone: dose.timeZone }).toFormat('HH:mm');
  const title = dose.late
    ? `Toma atrasada: ${dose.medicationName}`
    : dose.first
      ? `Hora de tu medicina: ${dose.medicationName}`
      : `Recordatorio: ${dose.medicationName}`;
  const url = `/today?doseId=${dose.id}`;
  return {
    notification: {
      title,
      body: `${dose.dosage} · ${dose.diagnosisName} (${time})`,
      icon: '/icons/icon-192.png',
      badge: '/icons/badge-72.png',
      vibrate: [300, 150, 300, 150, 300],
      tag: `dose-${dose.id}`,
      renotify: true,
      requireInteraction: true,
      timestamp: dose.effectiveAt.getTime(),
      actions: [
        { action: DoseAction.TAKE, title: 'Tomada' },
        { action: DoseAction.SNOOZE, title: 'Posponer 10 min' },
      ],
      data: {
        url,
        doseId: dose.id,
        onActionClick: {
          default: { operation: 'navigateLastFocusedOrOpen', url },
          [DoseAction.TAKE]: { operation: 'sendRequest', url: links.take },
          [DoseAction.SNOOZE]: { operation: 'sendRequest', url: links.snooze },
        },
      },
    },
  };
}
