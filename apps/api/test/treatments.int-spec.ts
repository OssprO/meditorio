import type {
  CreateTreatmentRequest,
  ProblemDetails,
  TreatmentDto,
  TreatmentSummaryDto,
} from '@meditorio/contracts';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/platform/prisma/prisma.service.js';
import { FakeClock } from '../src/testing/fakes.js';
import { createTestApp, signIn, signUp } from './support/app.js';

/** The five mixed medications of SPEC.md §8, criterion 1 (Mexico City, UTC-6). */
const fiveMedications: CreateTreatmentRequest = {
  diagnosisName: 'Faringitis estreptocócica',
  notes: 'Revisión en una semana',
  startAt: '2026-12-08T07:00:00-06:00',
  medications: [
    {
      name: 'Amoxicilina 500 mg',
      dosage: '1 cápsula',
      instructions: 'Con alimentos',
      scheduleMode: 'INTERVAL',
      firstDoseAt: '2026-12-08T08:00:00-06:00',
      intervalHours: 8,
      durationDays: 7,
    },
    {
      name: 'Ibuprofeno 400 mg',
      dosage: '1 tableta',
      scheduleMode: 'INTERVAL',
      firstDoseAt: '2026-12-08T09:30:00-06:00',
      intervalHours: 6,
      durationDays: 3,
    },
    {
      name: 'Paracetamol 500 mg',
      dosage: '1 tableta',
      scheduleMode: 'INTERVAL',
      firstDoseAt: '2026-12-08T10:00:00-06:00',
      intervalHours: 5,
      durationDays: 2,
    },
    {
      name: 'Omeprazol 20 mg',
      dosage: '1 cápsula',
      instructions: 'En ayunas',
      scheduleMode: 'FIXED_TIMES',
      // No firstDoseAt: it starts with the treatment.
      fixedTimes: ['07:00'],
      durationDays: 14,
    },
    {
      name: 'Loratadina 10 mg',
      dosage: '1 tableta',
      scheduleMode: 'FIXED_TIMES',
      firstDoseAt: '2026-12-08T12:00:00-06:00',
      fixedTimes: ['21:00', '09:00'],
      durationDays: 10,
    },
  ],
};

describe('treatments over HTTP', () => {
  // 06:00 in Mexico City, before every first dose.
  const start = new Date('2026-12-08T12:00:00Z');
  const clock = new FakeClock(start);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let auth: { Authorization: string };
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
  });
  afterAll(() => app.close());
  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE app_user CASCADE`;
    clock.set(start);
    ({ auth } = await signUp(app, 'ana@example.com'));
  });

  const create = async (body: CreateTreatmentRequest = fiveMedications) =>
    (await http().post('/api/treatments').set(auth).send(body).expect(201)).body as TreatmentDto;

  it('creates exactly the expected doses and end of a five-medication treatment', async () => {
    const treatment = await create();

    expect(treatment).toMatchObject({
      diagnosisName: 'Faringitis estreptocócica',
      status: 'ACTIVE',
      startAt: '2026-12-08T13:00:00.000Z',
      endAt: '2026-12-21T13:00:00.000Z', // the last omeprazole, 07:00 on the 21st
      progress: { total: 77, taken: 0, open: 77, percent: 0 },
    });
    expect(treatment.medications.map((m) => m.progress.total)).toEqual([21, 12, 10, 14, 20]);
    expect(treatment.medications[3]).toMatchObject({
      firstDoseAt: '2026-12-08T13:00:00.000Z',
      instructions: 'En ayunas',
      intervalHours: null,
      fixedTimes: ['07:00'],
    });
    expect(treatment.medications[4]?.fixedTimes).toEqual(['09:00', '21:00']);

    // Each dose is due at its own time and will be notified then.
    const doses = await prisma.doseEvent.findMany({ orderBy: { scheduledAt: 'asc' } });
    expect(doses).toHaveLength(77);
    expect(doses.every((d) => d.status === 'PENDING')).toBe(true);
    expect(doses.every((d) => d.effectiveAt.getTime() === d.scheduledAt.getTime())).toBe(true);
    expect(doses.every((d) => d.nextNotifyAt?.getTime() === d.scheduledAt.getTime())).toBe(true);
  });

  it('validates the request against the shared contract', async () => {
    const response = await http()
      .post('/api/treatments')
      .set(auth)
      .send({
        ...fiveMedications,
        medications: [
          { ...fiveMedications.medications[0], intervalHours: 0 },
          { ...fiveMedications.medications[3], fixedTimes: ['7am'] },
        ],
      })
      .expect(400);
    expect((response.body as ProblemDetails).errors?.map((e) => e.path)).toEqual([
      'medications.0.intervalHours',
      'medications.1.fixedTimes.0',
    ]);
  });

  it('lists newest first, filters by status and hides other users', async () => {
    const first = await create();
    clock.advance(1000);
    const second = await create({ ...fiveMedications, startAt: '2026-12-09T07:00:00-06:00' });
    await http().patch(`/api/treatments/${first.id}/cancel`).set(auth).expect(200);

    const all = (await http().get('/api/treatments').set(auth).expect(200))
      .body as TreatmentSummaryDto[];
    expect(all.map((t) => t.id)).toEqual([second.id, first.id]);
    const active = (await http().get('/api/treatments?status=ACTIVE').set(auth).expect(200))
      .body as TreatmentSummaryDto[];
    expect(active.map((t) => t.id)).toEqual([second.id]);
    await http().get('/api/treatments?status=DONE').set(auth).expect(400);

    const bea = await signUp(app, 'bea@example.com');
    await http().get(`/api/treatments/${first.id}`).set(bea.auth).expect(404);
    await http().patch(`/api/treatments/${first.id}/cancel`).set(bea.auth).expect(404);
    expect((await http().get('/api/treatments').set(bea.auth).expect(200)).body).toEqual([]);
    await http().get('/api/treatments/not-a-uuid').set(auth).expect(400);
  });

  it('edits only the future pending doses, keeping history', async () => {
    const treatment = await create({
      diagnosisName: 'Gripe',
      startAt: '2026-12-08T06:00:00-06:00',
      medications: [
        {
          name: 'Paracetamol',
          dosage: '1 tableta',
          scheduleMode: 'INTERVAL',
          intervalHours: 6,
          durationDays: 2,
        },
        {
          name: 'Vitamina C',
          dosage: '1 tableta',
          scheduleMode: 'FIXED_TIMES',
          fixedTimes: ['08:00'],
          durationDays: 3,
        },
      ],
    });
    const [paracetamol, vitamin] = treatment.medications;
    // 13:00 local: the 06:00 and 12:00 paracetamol and the 08:00 vitamin are past; one taken.
    clock.advance(7 * 3_600_000);
    auth = await signIn(app, 'ana@example.com');
    const firstDose = await prisma.doseEvent.findFirstOrThrow({
      where: { medicationId: paracetamol!.id },
      orderBy: { scheduledAt: 'asc' },
    });
    await prisma.doseEvent.update({
      where: { id: firstDose.id },
      data: { status: 'TAKEN', resolvedAt: clock.now() },
    });

    const edited = (
      await http()
        .patch(`/api/treatments/${treatment.id}`)
        .set(auth)
        .send({
          diagnosisName: 'Gripe fuerte',
          startAt: '2026-12-08T06:00:00-06:00',
          medications: [
            {
              id: paracetamol!.id,
              name: 'Paracetamol',
              dosage: '1 tableta',
              scheduleMode: 'INTERVAL',
              firstDoseAt: '2026-12-08T06:00:00-06:00',
              intervalHours: 8,
              durationDays: 2,
            },
            {
              name: 'Ibuprofeno',
              dosage: '1 tableta',
              scheduleMode: 'INTERVAL',
              firstDoseAt: '2026-12-08T12:00:00-06:00',
              intervalHours: 12,
              durationDays: 1,
            },
          ],
        })
        .expect(200)
    ).body as TreatmentDto;

    expect(edited.diagnosisName).toBe('Gripe fuerte');
    // Paracetamol (local times): the taken 06:00 and the overdue 12:00 stay. From now on it is
    // every 8 h from 06:00 within 48 h: 14:00, 22:00, 06:00 (already there), 14:00 and 22:00.
    const kept = await prisma.doseEvent.findMany({
      where: { medicationId: paracetamol!.id },
      orderBy: { scheduledAt: 'asc' },
    });
    expect(kept.map((d) => [d.scheduledAt.toISOString(), d.status])).toEqual([
      ['2026-12-08T12:00:00.000Z', 'TAKEN'],
      ['2026-12-08T18:00:00.000Z', 'PENDING'],
      ['2026-12-08T20:00:00.000Z', 'PENDING'],
      ['2026-12-09T04:00:00.000Z', 'PENDING'],
      ['2026-12-09T12:00:00.000Z', 'PENDING'],
      ['2026-12-09T20:00:00.000Z', 'PENDING'],
      ['2026-12-10T04:00:00.000Z', 'PENDING'],
    ]);
    // Ibuprofen is new: only its future 00:00 dose; its 12:00 one is already past.
    const ibuprofen = edited.medications.find((m) => m.name === 'Ibuprofeno');
    expect(ibuprofen?.progress.total).toBe(1);
    // The vitamin had no history: it is gone with its doses.
    expect(edited.medications.map((m) => m.id)).not.toContain(vitamin!.id);
    expect(edited.endAt).toBe('2026-12-10T04:00:00.000Z');
  });

  it('keeps a removed medication with history, ended, and skips its overdue doses', async () => {
    const treatment = await create({
      diagnosisName: 'Gripe',
      startAt: '2026-12-08T06:00:00-06:00',
      medications: [
        {
          name: 'Paracetamol',
          dosage: '1 tableta',
          scheduleMode: 'INTERVAL',
          intervalHours: 6,
          durationDays: 1,
        },
      ],
    });
    clock.advance(7 * 3_600_000); // 13:00 local
    auth = await signIn(app, 'ana@example.com');
    const [first] = await prisma.doseEvent.findMany({ orderBy: { scheduledAt: 'asc' } });
    await prisma.doseEvent.update({ where: { id: first!.id }, data: { status: 'TAKEN' } });

    const edited = (
      await http()
        .patch(`/api/treatments/${treatment.id}`)
        .set(auth)
        .send({
          diagnosisName: 'Gripe',
          startAt: '2026-12-08T06:00:00-06:00',
          medications: [
            {
              name: 'Ibuprofeno',
              dosage: '1 tableta',
              scheduleMode: 'INTERVAL',
              firstDoseAt: '2026-12-08T14:00:00-06:00',
              intervalHours: 8,
              durationDays: 1,
            },
          ],
        })
        .expect(200)
    ).body as TreatmentDto;

    const ended = edited.medications.find((m) => m.name === 'Paracetamol');
    expect(ended).toMatchObject({
      endedAt: clock.now().toISOString(),
      progress: { total: 2, taken: 1, skipped: 1, open: 0 },
    });
  });

  it('cancels: every open dose is skipped, and a cancelled treatment cannot be edited', async () => {
    const treatment = await create();
    clock.advance(3 * 3_600_000);
    auth = await signIn(app, 'ana@example.com');
    const cancelled = (
      await http().patch(`/api/treatments/${treatment.id}/cancel`).set(auth).expect(200)
    ).body as TreatmentDto;
    expect(cancelled).toMatchObject({
      status: 'CANCELLED',
      progress: { total: 77, skipped: 77, open: 0 },
    });
    expect(await prisma.doseEvent.count({ where: { nextNotifyAt: { not: null } } })).toBe(0);

    await http().patch(`/api/treatments/${treatment.id}/cancel`).set(auth).expect(200);
    const response = await http()
      .patch(`/api/treatments/${treatment.id}`)
      .set(auth)
      .send(fiveMedications)
      .expect(409);
    expect(response.body).toMatchObject({ code: 'TREATMENT_NOT_ACTIVE' });
  });

  it('deletes a treatment with its medications and doses, only for its owner', async () => {
    const kept = await create();
    const treatment = await create();
    const bea = await signUp(app, 'bea@example.com');
    await http().delete(`/api/treatments/${treatment.id}`).set(bea.auth).expect(404);
    await http().delete('/api/treatments/not-a-uuid').set(auth).expect(400);

    await http().delete(`/api/treatments/${treatment.id}`).set(auth).expect(204);
    await http().get(`/api/treatments/${treatment.id}`).set(auth).expect(404);
    await http().delete(`/api/treatments/${treatment.id}`).set(auth).expect(404);
    const list = (await http().get('/api/treatments').set(auth).expect(200))
      .body as TreatmentSummaryDto[];
    expect(list.map((t) => t.id)).toEqual([kept.id]);
    expect(await prisma.medication.count({ where: { treatmentId: treatment.id } })).toBe(0);
    expect(await prisma.doseEvent.count()).toBe(77);
  });

  it('does not notify the past doses of a treatment that started days ago', async () => {
    await create({
      diagnosisName: 'Antibiótico',
      startAt: '2026-12-05T07:00:00-06:00',
      medications: [
        {
          name: 'Amoxicilina',
          dosage: '1 cápsula',
          scheduleMode: 'INTERVAL',
          intervalHours: 8,
          durationDays: 7,
        },
      ],
    });
    const doses = await prisma.doseEvent.findMany({ orderBy: { scheduledAt: 'asc' } });
    expect(doses).toHaveLength(21);
    const past = doses.filter((d) => d.scheduledAt <= clock.now());
    // From 07:00 on the 5th to 06:00 on the 8th: 9 doses, the last one 1 h ago.
    expect(past).toHaveLength(9);
    expect(past.every((d) => d.nextNotifyAt === null)).toBe(true);
    expect(doses.slice(9).every((d) => d.nextNotifyAt !== null)).toBe(true);
  });
});
