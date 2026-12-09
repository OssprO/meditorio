import type { CreateTreatmentRequest, TreatmentDto } from '@meditorio/contracts';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  DOSE_DISPATCH_REPOSITORY,
  type DoseDispatchRepository,
} from '../src/modules/doses/domain/notices.js';
import { PrismaService } from '../src/platform/prisma/prisma.service.js';
import { FakeClock } from '../src/testing/fakes.js';
import { createTestApp, signIn, signUp } from './support/app.js';

const MIN = 60_000;
const T = new Date('2026-12-08T14:00:00Z'); // 08:00 in Mexico City

describe('dose scheduler against PostgreSQL', () => {
  const clock = new FakeClock();
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let dispatch: DoseDispatchRepository;
  let auth: { Authorization: string };
  const http = () => request(app.getHttpServer());
  const after = (minutes: number) => new Date(T.getTime() + minutes * MIN);

  beforeAll(async () => {
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    dispatch = app.get(DOSE_DISPATCH_REPOSITORY);
  });
  afterAll(() => app.close());
  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE app_user CASCADE`;
    clock.set(new Date(T.getTime() - MIN));
    ({ auth } = await signUp(app, 'ana@example.com'));
  });

  /** A treatment of medications taken every `intervalHours` from T (created a minute before). */
  async function treatment(count: number, intervalHours = 24, durationDays = 1) {
    const body: CreateTreatmentRequest = {
      diagnosisName: 'Prueba',
      startAt: T.toISOString(),
      medications: Array.from({ length: count }, (_, i) => ({
        name: `Medicamento ${i}`,
        dosage: '1',
        scheduleMode: 'INTERVAL' as const,
        intervalHours,
        durationDays,
      })),
    };
    return (await http().post('/api/treatments').set(auth).send(body).expect(201))
      .body as TreatmentDto;
  }
  const dose = (id: string) => prisma.doseEvent.findUniqueOrThrow({ where: { id } });

  it('never gives the same dose to two concurrent claims', async () => {
    await treatment(20);
    await treatment(20);

    const claimed: string[] = [];
    for (let round = 0; round < 10; round++) {
      const results = await Promise.all(Array.from({ length: 4 }, () => dispatch.claimDue(T, 7)));
      const ids = results.flat().map((d) => d.id);
      if (ids.length === 0) break;
      claimed.push(...ids);
    }
    expect(claimed).toHaveLength(40);
    expect(new Set(claimed).size).toBe(40);
    const counts = await prisma.doseEvent.groupBy({ by: ['notifiedCount'], _count: true });
    expect(counts).toEqual([{ notifiedCount: 1, _count: 40 }]);
  });

  it('notifies when due, then 3 reminders 10 minutes apart, and a snooze starts over', async () => {
    const { medications } = await treatment(1);
    const [only] = await prisma.doseEvent.findMany({
      where: { medicationId: medications[0]!.id },
    });

    expect(await dispatch.claimDue(after(-1), 10)).toEqual([]);
    const [first] = await dispatch.claimDue(T, 10);
    expect(first).toMatchObject({
      id: only!.id,
      timeZone: 'America/Mexico_City',
      medicationName: 'Medicamento 0',
      diagnosisName: 'Prueba',
      scheduledAt: T,
      effectiveAt: T,
      first: true,
      late: false,
    });
    expect(await dose(only!.id)).toMatchObject({ reminderCount: 0, nextNotifyAt: after(10) });
    expect(await dispatch.claimDue(after(5), 10)).toEqual([]);

    for (const [minute, reminder] of [
      [10, 1],
      [20, 2],
      [30, 3],
    ] as const) {
      const [sent] = await dispatch.claimDue(after(minute), 10);
      expect(sent).toMatchObject({ first: false, late: false });
      expect(await dose(only!.id)).toMatchObject({
        reminderCount: reminder,
        nextNotifyAt: reminder < 3 ? after(minute + 10) : null,
      });
    }
    expect(await dispatch.claimDue(after(60), 10)).toEqual([]);
    expect(await dose(only!.id)).toMatchObject({ notifiedCount: 4 });

    // «Posponer 10 min» at 08:41: notified again at 08:51, as a first notification.
    clock.set(after(41));
    auth = await signIn(app, 'ana@example.com');
    await http().post(`/api/doses/${only!.id}/snooze`).set(auth).expect(200);
    expect(await dispatch.claimDue(after(50), 10)).toEqual([]);
    const [again] = await dispatch.claimDue(after(51), 10);
    expect(again).toMatchObject({ first: true, effectiveAt: after(51), scheduledAt: T });
    expect(await dose(only!.id)).toMatchObject({ reminderCount: 0, notifiedCount: 5 });
  });

  it('keeps reminders on whole minutes, whatever the milliseconds of the tick', async () => {
    await treatment(1);
    const ms = (at: Date, extra: number) => new Date(at.getTime() + extra);
    expect(await dispatch.claimDue(ms(T, 13), 10)).toHaveLength(1);
    const [row] = await prisma.doseEvent.findMany();
    expect(row?.nextNotifyAt).toEqual(after(10));
    expect(await dispatch.claimDue(ms(after(10), 5), 10)).toMatchObject([{ first: false }]);
  });

  it('sends a single late notice after an outage, then the usual reminders', async () => {
    await treatment(1);
    const [late] = await dispatch.claimDue(after(40), 10);
    expect(late).toMatchObject({ first: true, late: true });
    expect(await dispatch.claimDue(after(41), 10)).toEqual([]);
    expect(await dispatch.claimDue(after(50), 10)).toMatchObject([{ first: false, late: false }]);
  });

  it('skips superseded doses, resolved ones and cancelled treatments', async () => {
    const hourly = await treatment(1, 1);
    // At 09:01 the 08:00 dose was never notified, but the 09:00 one is due: only that one goes.
    const sent = await dispatch.claimDue(after(61), 10);
    expect(sent.map((d) => d.scheduledAt)).toEqual([after(60)]);

    await http().patch(`/api/treatments/${hourly.id}/cancel`).set(auth).expect(200);
    expect(await dispatch.claimDue(after(130), 10)).toEqual([]);
  });

  it('marks forgotten doses missed and completes finished treatments', async () => {
    const every6h = await treatment(1, 6);
    const doses = await prisma.doseEvent.findMany({ orderBy: { scheduledAt: 'asc' } });
    await prisma.doseEvent.update({ where: { id: doses[1]!.id }, data: { status: 'TAKEN' } });

    // 14:01: the 08:00 dose was superseded by the 14:00 one.
    expect(await dispatch.markMissed(after(6 * 60 + 1))).toBe(1);
    expect(await dose(doses[0]!.id)).toMatchObject({ status: 'MISSED', nextNotifyAt: null });
    expect(await dispatch.completeFinished(after(6 * 60 + 1))).toBe(0);

    // 12 h after the last one (02:00), nothing is left open.
    expect(await dispatch.markMissed(after(30 * 60))).toBe(2);
    expect(await dispatch.completeFinished(after(30 * 60))).toBe(1);
    const finished = await prisma.treatment.findUniqueOrThrow({ where: { id: every6h.id } });
    expect(finished.status).toBe('COMPLETED');
  });
});
