import { Inject, Injectable } from '@nestjs/common';
import {
  LATE_NOTIFICATION_MINUTES,
  MAX_REMINDERS,
  MISSED_AFTER_HOURS,
  REMINDER_INTERVAL_MINUTES,
} from '@meditorio/contracts';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import { startOfMinute } from '../domain/dose.js';
import type { DoseDispatchRepository, DueDose } from '../domain/notices.js';

const MINUTE_MS = 60_000;

/**
 * Raw SQL: the claim must lock, update and return in one statement, which Prisma's query
 * API cannot express. Raw updates also set `updated_at` themselves (@updatedAt is filled in
 * by the Prisma client, not by the database).
 */
@Injectable()
export class PrismaDoseDispatchRepository implements DoseDispatchRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async claimDue(now: Date, limit: number): Promise<DueDose[]> {
    const lateBefore = new Date(now.getTime() - LATE_NOTIFICATION_MINUTES * MINUTE_MS);
    const missedBefore = new Date(now.getTime() - MISSED_AFTER_HOURS * 60 * MINUTE_MS);
    // On a whole minute, whatever the milliseconds of `now`: the next tick must find it due.
    const nextReminderAt = new Date(
      startOfMinute(now).getTime() + REMINDER_INTERVAL_MINUTES * MINUTE_MS,
    );
    // SKIP LOCKED: a concurrent claim passes over the rows this one holds instead of waiting
    // for them. `OF d` locks only the doses, not their medications and treatments.
    return this.prisma.$queryRaw<DueDose[]>`
      WITH due AS (
        SELECT d.id,
               (d.last_notified_at IS NULL OR d.last_notified_at < d.effective_at) AS is_first,
               d.next_notify_at < ${lateBefore} AS is_late
        FROM dose_event d
        JOIN medication m ON m.id = d.medication_id
        JOIN treatment t ON t.id = m.treatment_id
        WHERE d.status IN ('PENDING', 'SNOOZED')
          AND d.next_notify_at <= ${now}
          AND d.scheduled_at > ${missedBefore}
          AND m.ended_at IS NULL
          AND t.status = 'ACTIVE'
          AND NOT EXISTS (
            SELECT 1 FROM dose_event n
            WHERE n.medication_id = d.medication_id
              AND n.scheduled_at > d.scheduled_at
              AND n.scheduled_at <= ${now}
          )
        ORDER BY d.next_notify_at
        LIMIT ${limit}
        FOR UPDATE OF d SKIP LOCKED
      ), sent AS (
        UPDATE dose_event d
        SET last_notified_at = ${now},
            notified_count = d.notified_count + 1,
            reminder_count = CASE WHEN due.is_first THEN 0 ELSE d.reminder_count + 1 END,
            next_notify_at = CASE
              WHEN (CASE WHEN due.is_first THEN 0 ELSE d.reminder_count + 1 END) < ${MAX_REMINDERS}
              THEN ${nextReminderAt}::timestamptz
              ELSE NULL
            END,
            updated_at = ${now}
        FROM due
        WHERE d.id = due.id
        RETURNING d.id, d.medication_id, d.scheduled_at, d.effective_at, due.is_first, due.is_late
      )
      SELECT sent.id,
             t.patient_user_id AS "userId",
             u.timezone AS "timeZone",
             m.name AS "medicationName",
             m.dosage,
             t.diagnosis_name AS "diagnosisName",
             sent.scheduled_at AS "scheduledAt",
             sent.effective_at AS "effectiveAt",
             sent.is_first AS "first",
             sent.is_late AS "late"
      FROM sent
      JOIN medication m ON m.id = sent.medication_id
      JOIN treatment t ON t.id = m.treatment_id
      JOIN app_user u ON u.id = t.patient_user_id
      ORDER BY sent.effective_at`;
  }

  markMissed(now: Date): Promise<number> {
    const missedBefore = new Date(now.getTime() - MISSED_AFTER_HOURS * 60 * MINUTE_MS);
    return this.prisma.$executeRaw`
      UPDATE dose_event d
      SET status = 'MISSED', resolved_at = ${now}, next_notify_at = NULL, updated_at = ${now}
      WHERE d.status IN ('PENDING', 'SNOOZED')
        AND (
          d.scheduled_at <= ${missedBefore}
          OR EXISTS (
            SELECT 1 FROM dose_event n
            WHERE n.medication_id = d.medication_id
              AND n.scheduled_at > d.scheduled_at
              AND n.scheduled_at <= ${now}
          )
        )`;
  }

  completeFinished(now: Date): Promise<number> {
    return this.prisma.$executeRaw`
      UPDATE treatment t
      SET status = 'COMPLETED', updated_at = ${now}
      WHERE t.status = 'ACTIVE'
        AND NOT EXISTS (
          SELECT 1 FROM dose_event d
          JOIN medication m ON m.id = d.medication_id
          WHERE m.treatment_id = t.id AND d.status IN ('PENDING', 'SNOOZED')
        )`;
  }
}
