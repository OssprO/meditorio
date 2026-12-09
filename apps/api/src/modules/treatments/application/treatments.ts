import { Inject, Injectable } from '@nestjs/common';
import { TreatmentStatus } from '@meditorio/contracts';
import { computeEndAt } from '@meditorio/schedule-engine';
import { CLOCK, type Clock } from '../../../platform/clock/clock.js';
import { ConflictError, NotFoundError } from '../../../shared/errors.js';
import {
  initialNotifyAt,
  TREATMENT_REPOSITORY,
  type TreatmentDetail,
  type TreatmentRepository,
  type TreatmentSummary,
} from '../domain/treatment.js';
import {
  type NewTreatmentInput,
  planTreatmentEdit,
  type TreatmentInput,
} from '../domain/treatment-edit.js';
import { ScheduleGenerator } from './schedule-generator.js';

/** A user's treatments: `/api/treatments`. Every lookup is scoped to the user. */
@Injectable()
export class Treatments {
  constructor(
    @Inject(TREATMENT_REPOSITORY) private readonly treatments: TreatmentRepository,
    @Inject(ScheduleGenerator) private readonly schedules: ScheduleGenerator,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /**
   * Stores the treatment with every dose of every medication. A treatment that started in
   * the past keeps its past doses (they count in its progress) but they are not notified.
   */
  async create(userId: string, input: NewTreatmentInput): Promise<TreatmentDetail> {
    const dosesOf = await this.schedules.forUser(userId);
    const now = this.clock.now();
    const medications = input.medications.map((plan) => ({
      ...plan,
      doses: dosesOf(plan).map((scheduledAt) => ({
        scheduledAt,
        nextNotifyAt: initialNotifyAt(scheduledAt, now),
      })),
    }));
    const endAt =
      computeEndAt(medications.flatMap((m) => m.doses.map((d) => d.scheduledAt))) ??
      input.details.startAt;
    const id = await this.treatments.create({
      userId,
      ...input.details,
      endAt,
      medications,
    });
    return this.get(userId, id);
  }

  async get(userId: string, id: string): Promise<TreatmentDetail> {
    const treatment = await this.treatments.findDetail(userId, id);
    if (!treatment) throw notFound();
    return treatment;
  }

  list(userId: string, status?: TreatmentStatus): Promise<TreatmentSummary[]> {
    return this.treatments.list(userId, status);
  }

  async edit(userId: string, id: string, input: TreatmentInput): Promise<TreatmentDetail> {
    const dosesOf = await this.schedules.forUser(userId);
    const now = this.clock.now();
    const found = await this.treatments.edit(
      userId,
      id,
      (current) => planTreatmentEdit(current, input, dosesOf, now),
      now,
    );
    if (!found) throw notFound();
    return this.get(userId, id);
  }

  /** Cancelling twice is fine; a finished treatment cannot be cancelled. */
  async cancel(userId: string, id: string): Promise<TreatmentDetail> {
    const previous = await this.treatments.cancel(userId, id, this.clock.now());
    if (previous === null) throw notFound();
    if (previous === TreatmentStatus.COMPLETED) {
      throw new ConflictError('TREATMENT_NOT_ACTIVE', 'A completed treatment cannot be cancelled');
    }
    return this.get(userId, id);
  }

  /**
   * Gone for good, in any status: a test treatment or one entered by mistake. Its doses go
   * with it, so the scheduler never notifies them again.
   */
  async delete(userId: string, id: string): Promise<void> {
    if (!(await this.treatments.delete(userId, id))) throw notFound();
  }
}

function notFound(): NotFoundError {
  return new NotFoundError('TREATMENT_NOT_FOUND', 'No such treatment');
}
