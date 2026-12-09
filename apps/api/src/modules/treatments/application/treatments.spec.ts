import { ScheduleMode, TreatmentStatus } from '@meditorio/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { FakeClock, InMemoryUsers } from '../../../testing/fakes.js';
import { Profiles } from '../../users/application/profiles.js';
import type {
  EditableTreatment,
  NewTreatment,
  TreatmentDetail,
  TreatmentEdit,
  TreatmentRepository,
  TreatmentSummary,
} from '../domain/treatment.js';
import { ScheduleGenerator } from './schedule-generator.js';
import { Treatments } from './treatments.js';

const detail = (id: string): TreatmentDetail => ({
  id,
  patientUserId: 'u1',
  diagnosisName: 'Faringitis',
  notes: null,
  startAt: new Date(0),
  endAt: new Date(0),
  status: TreatmentStatus.ACTIVE,
  counts: { total: 0, taken: 0, skipped: 0, missed: 0, open: 0 },
  medications: [],
});

/** Records what the use cases ask of storage; `current` is what an edit finds. */
class StubTreatments implements TreatmentRepository {
  created: NewTreatment[] = [];
  edits: TreatmentEdit[] = [];
  current: EditableTreatment | null = null;
  statusBeforeCancel: TreatmentStatus | null = TreatmentStatus.ACTIVE;
  stored = new Set<string>(['t1']);

  create(treatment: NewTreatment): Promise<string> {
    this.created.push(treatment);
    this.stored.add('new');
    return Promise.resolve('new');
  }
  findDetail(_userId: string, id: string): Promise<TreatmentDetail | null> {
    return Promise.resolve(this.stored.has(id) ? detail(id) : null);
  }
  list(): Promise<TreatmentSummary[]> {
    return Promise.resolve([detail('t1')]);
  }
  edit(
    _userId: string,
    _id: string,
    plan: (current: EditableTreatment) => TreatmentEdit,
  ): Promise<boolean> {
    if (!this.current) return Promise.resolve(false);
    this.edits.push(plan(this.current));
    return Promise.resolve(true);
  }
  cancel(): Promise<TreatmentStatus | null> {
    return Promise.resolve(this.statusBeforeCancel);
  }
  delete(_userId: string, id: string): Promise<boolean> {
    return Promise.resolve(this.stored.delete(id));
  }
}

describe('Treatments', () => {
  const clock = new FakeClock(new Date('2026-12-08T15:00:00Z')); // 09:00 in Mexico City
  let repository: StubTreatments;
  let treatments: Treatments;
  let userId: string;

  beforeEach(async () => {
    const users = new InMemoryUsers(clock);
    userId = (await users.create({
      email: 'ana@example.com',
      name: 'Ana',
      timezone: 'America/Mexico_City',
      passwordHash: 'x',
    }))!.id;
    repository = new StubTreatments();
    treatments = new Treatments(repository, new ScheduleGenerator(new Profiles(users)), clock);
  });

  const fixedTimes = {
    name: 'Amoxicilina',
    dosage: '1 cápsula',
    instructions: null,
    scheduleMode: ScheduleMode.FIXED_TIMES,
    firstDoseAt: new Date('2026-12-08T14:00:00Z'), // 08:00 local
    durationDays: 2,
    intervalHours: null,
    fixedTimes: ['08:00', '20:00'],
  };
  const details = { diagnosisName: 'Faringitis', notes: null, startAt: fixedTimes.firstDoseAt };

  it('creates every dose in the user time zone, notifying only those not long past', async () => {
    await expect(
      treatments.create(userId, { details, medications: [fixedTimes] }),
    ).resolves.toMatchObject({ id: 'new' });

    const [created] = repository.created;
    // 08:00 and 20:00 local (UTC-6) on two days; the first one is an hour old.
    expect(created?.medications[0]?.doses).toEqual([
      { scheduledAt: new Date('2026-12-08T14:00:00Z'), nextNotifyAt: null },
      ...['2026-12-09T02:00:00Z', '2026-12-09T14:00:00Z', '2026-12-10T02:00:00Z'].map((iso) => ({
        scheduledAt: new Date(iso),
        nextNotifyAt: new Date(iso),
      })),
    ]);
    expect(created).toMatchObject({ userId, endAt: new Date('2026-12-10T02:00:00Z') });
  });

  it('answers 404 for a treatment the user does not have', async () => {
    await expect(treatments.get(userId, 'nope')).rejects.toMatchObject({
      code: 'TREATMENT_NOT_FOUND',
      status: 404,
    });
    await expect(treatments.list(userId)).resolves.toHaveLength(1);
  });

  it('edits through the planner, with the user time zone', async () => {
    await expect(
      treatments.edit(userId, 't1', { details, medications: [fixedTimes] }),
    ).rejects.toMatchObject({ status: 404 });

    repository.current = {
      treatment: { ...detail('t1') },
      medications: [],
    };
    await treatments.edit(userId, 't1', { details, medications: [fixedTimes] });
    // A new medication in an edit gets only future doses.
    expect(repository.edits[0]?.add[0]?.doses.map((d) => d.scheduledAt)).toEqual(
      ['2026-12-09T02:00:00Z', '2026-12-09T14:00:00Z', '2026-12-10T02:00:00Z'].map(
        (iso) => new Date(iso),
      ),
    );
  });

  it('cancels active treatments, again harmlessly, but not completed ones', async () => {
    await expect(treatments.cancel(userId, 't1')).resolves.toMatchObject({ id: 't1' });
    repository.statusBeforeCancel = TreatmentStatus.CANCELLED;
    await expect(treatments.cancel(userId, 't1')).resolves.toMatchObject({ id: 't1' });
    repository.statusBeforeCancel = TreatmentStatus.COMPLETED;
    await expect(treatments.cancel(userId, 't1')).rejects.toMatchObject({
      code: 'TREATMENT_NOT_ACTIVE',
      status: 409,
    });
    repository.statusBeforeCancel = null;
    await expect(treatments.cancel(userId, 't1')).rejects.toMatchObject({ status: 404 });
  });

  it('deletes a treatment once, then answers 404', async () => {
    await expect(treatments.delete(userId, 't1')).resolves.toBeUndefined();
    expect(repository.stored.has('t1')).toBe(false);
    await expect(treatments.delete(userId, 't1')).rejects.toMatchObject({
      code: 'TREATMENT_NOT_FOUND',
      status: 404,
    });
  });
});
