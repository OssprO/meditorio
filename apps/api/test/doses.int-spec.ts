import type { CreateTreatmentRequest, DoseDto, TodayDosesResponse } from '@meditorio/contracts';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ACTION_TOKENS, type ActionTokens } from '../src/modules/doses/domain/action-tokens.js';
import { PrismaService } from '../src/platform/prisma/prisma.service.js';
import { FakeClock } from '../src/testing/fakes.js';
import { createTestApp, signIn, signUp } from './support/app.js';

/** 08:00, 14:00 and 20:00 in Mexico City, for 2 days. */
const threeTimesADay: CreateTreatmentRequest = {
  diagnosisName: 'Faringitis',
  startAt: '2026-12-08T08:00:00-06:00',
  medications: [
    {
      name: 'Amoxicilina 500 mg',
      dosage: '1 cápsula',
      scheduleMode: 'FIXED_TIMES',
      fixedTimes: ['08:00', '14:00', '20:00'],
      durationDays: 2,
    },
  ],
};

describe('doses over HTTP', () => {
  const start = new Date('2026-12-08T13:00:00Z'); // 07:00 in Mexico City
  const clock = new FakeClock(start);
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let tokens: ActionTokens;
  let auth: { Authorization: string };
  let userId: string;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
    tokens = app.get(ACTION_TOKENS);
  });
  afterAll(() => app.close());
  beforeEach(async () => {
    await prisma.$executeRaw`TRUNCATE app_user CASCADE`;
    clock.set(start);
    ({ auth, userId } = await signUp(app, 'ana@example.com'));
    await http().post('/api/treatments').set(auth).send(threeTimesADay).expect(201);
  });

  /** Moves the clock and signs in again: the access token lasts 15 minutes. */
  async function at(iso: string) {
    clock.set(new Date(iso));
    auth = await signIn(app, 'ana@example.com');
  }
  const today = async () =>
    (await http().get('/api/doses/today').set(auth).expect(200)).body as TodayDosesResponse;
  const act = async (id: string, action: string, status = 200) =>
    (await http().post(`/api/doses/${id}/${action}`).set(auth).expect(status)).body as DoseDto;

  it('shows the local day grouped and in order', async () => {
    await at('2026-12-08T20:30:00Z'); // 14:30 local
    const day = await today();
    expect(day).toMatchObject({ date: '2026-12-08', timezone: 'America/Mexico_City' });
    expect(day.dueNow.map((d) => d.scheduledAt)).toEqual([
      '2026-12-08T14:00:00.000Z',
      '2026-12-08T20:00:00.000Z',
    ]);
    expect(day.upcoming.map((d) => d.scheduledAt)).toEqual(['2026-12-09T02:00:00.000Z']);
    expect(day.dueNow[0]).toMatchObject({
      medicationName: 'Amoxicilina 500 mg',
      dosage: '1 cápsula',
      diagnosisName: 'Faringitis',
      status: 'PENDING',
    });
  });

  it('takes, snoozes and skips, never moving the other doses', async () => {
    await at('2026-12-08T14:05:00Z'); // 08:05 local
    const [first] = (await today()).dueNow;

    const snoozed = await act(first!.id, 'snooze');
    expect(snoozed).toMatchObject({
      status: 'SNOOZED',
      scheduledAt: '2026-12-08T14:00:00.000Z',
      effectiveAt: '2026-12-08T14:15:00.000Z',
      snoozeCount: 1,
    });
    // Now upcoming again, due in 10 minutes.
    expect((await today()).upcoming[0]?.id).toBe(first!.id);
    const row = await prisma.doseEvent.findUniqueOrThrow({ where: { id: first!.id } });
    expect(row).toMatchObject({ nextNotifyAt: new Date('2026-12-08T14:15:00Z'), reminderCount: 0 });

    const taken = await act(first!.id, 'take');
    expect(taken).toMatchObject({ status: 'TAKEN', resolvedAt: clock.now().toISOString() });
    expect(await act(first!.id, 'take')).toMatchObject({ status: 'TAKEN' });
    expect(
      (await http().post(`/api/doses/${first!.id}/skip`).set(auth).expect(409)).body,
    ).toMatchObject({ code: 'DOSE_ALREADY_RESOLVED' });

    // The next doses keep their original times.
    const later = await prisma.doseEvent.findMany({
      where: { id: { not: first!.id } },
      orderBy: { scheduledAt: 'asc' },
    });
    expect(later[0]).toMatchObject({
      scheduledAt: new Date('2026-12-08T20:00:00Z'),
      effectiveAt: new Date('2026-12-08T20:00:00Z'),
    });

    const upcoming = (await today()).upcoming[0]!;
    expect(
      (await http().post(`/api/doses/${upcoming.id}/snooze`).set(auth).expect(409)).body,
    ).toMatchObject({ code: 'DOSE_NOT_DUE' });
    expect(await act(upcoming.id, 'skip')).toMatchObject({ status: 'SKIPPED' });
    expect((await today()).completed.map((d) => d.status)).toEqual(['TAKEN', 'SKIPPED']);
  });

  it("hides other users' doses", async () => {
    await at('2026-12-08T14:05:00Z');
    const [dose] = (await today()).dueNow;
    const bea = await signUp(app, 'bea@example.com');
    await http().post(`/api/doses/${dose!.id}/take`).set(bea.auth).expect(404);
    expect((await http().get('/api/doses/today').set(bea.auth).expect(200)).body).toMatchObject({
      dueNow: [],
      upcoming: [],
    });
  });

  describe('notification buttons', () => {
    async function link(action: 'take' | 'snooze', overrides: object = {}) {
      const dose = await prisma.doseEvent.findFirstOrThrow({ orderBy: { scheduledAt: 'asc' } });
      const token = await tokens.sign(
        { doseId: dose.id, action, userId, version: dose.effectiveAt.getTime(), ...overrides },
        clock.now(),
      );
      return {
        dose,
        url: `/api/doses/${dose.id}/actions/${action}?t=${encodeURIComponent(token)}`,
      };
    }

    it('work without a session, once', async () => {
      await at('2026-12-08T14:02:00Z');
      const { dose, url } = await link('take');
      await http().get(url).expect(204);
      await http().get(url).expect(204);
      expect(await prisma.doseEvent.findUniqueOrThrow({ where: { id: dose.id } })).toMatchObject({
        status: 'TAKEN',
      });
    });

    it('snooze, and the older buttons then stop working', async () => {
      await at('2026-12-08T14:02:00Z');
      const { dose, url } = await link('snooze');
      await http().get(url).expect(204);
      const response = await http().get(url).expect(409);
      expect(response.body).toMatchObject({ code: 'STALE_ACTION_LINK' });
      expect(await prisma.doseEvent.findUniqueOrThrow({ where: { id: dose.id } })).toMatchObject({
        status: 'SNOOZED',
        snoozeCount: 1,
      });
    });

    it('refuse forged, expired, mismatched or access-token links', async () => {
      await at('2026-12-08T14:02:00Z');
      const { dose, url } = await link('take');
      await http().get(url.replace('/take?', '/snooze?')).expect(401);
      await http().get(`/api/doses/${dose.id}/actions/take?t=forged`).expect(401);
      await http().get(`/api/doses/${dose.id}/actions/take`).expect(400);
      await http().get(`/api/doses/${dose.id}/actions/skip?t=x`).expect(400);
      // An access token is signed with another secret and audience.
      const accessToken = auth.Authorization.replace('Bearer ', '');
      await http().get(`/api/doses/${dose.id}/actions/take?t=${accessToken}`).expect(401);

      clock.advance(24 * 3_600_000 + 1000);
      await http().get(url).expect(401);
    });
  });
});
