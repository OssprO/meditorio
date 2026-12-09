import { PrismaPg } from '@prisma/adapter-pg';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { PrismaClient } from '../src/platform/prisma/generated/client.js';

describe('the migrated schema', () => {
  let prisma: PrismaClient;

  beforeAll(async () => {
    prisma = new PrismaClient({
      adapter: new PrismaPg({ connectionString: inject('databaseUrl') }),
    });
    // Other files share the database and leave their rows behind.
    await prisma.$executeRaw`TRUNCATE app_user CASCADE`;
  });
  afterAll(() => prisma.$disconnect());

  it('keeps every instant as timestamptz', async () => {
    const columns = await prisma.$queryRaw<{ table_name: string; column_name: string }[]>`
      SELECT table_name, column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND data_type = 'timestamp without time zone'`;
    expect(columns).toEqual([]);
  });

  it('stores a treatment with its doses and returns the same instants', async () => {
    const user = await prisma.user.create({
      data: { email: 'ana@example.com', name: 'Ana', passwordHash: 'x' },
    });
    const at = new Date('2026-12-08T20:00:00.000Z');
    const treatment = await prisma.treatment.create({
      data: {
        patientUserId: user.id,
        createdByUserId: user.id,
        diagnosisName: 'Faringitis estreptocócica',
        startAt: at,
        endAt: at,
        medications: {
          create: {
            name: 'Amoxicilina 500 mg',
            dosage: '1 cápsula',
            durationDays: 1,
            firstDoseAt: at,
            scheduleMode: 'FIXED_TIMES',
            fixedTimes: ['08:00', '16:00'],
            doses: { create: { scheduledAt: at, effectiveAt: at, nextNotifyAt: at } },
          },
        },
      },
      include: { medications: { include: { doses: true } } },
    });
    const dose = treatment.medications[0]?.doses[0];
    expect(dose?.scheduledAt.toISOString()).toBe(at.toISOString());
    expect(dose?.status).toBe('PENDING');
    expect(treatment.medications[0]?.fixedTimes).toEqual(['08:00', '16:00']);
  });
});
