import { Inject, Injectable } from '@nestjs/common';
import { OPEN_DOSE_STATUSES, TreatmentStatus } from '@meditorio/contracts';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import type { Dose, DoseChange, DoseRepository, DoseVersion } from '../domain/dose.js';

const COLUMNS = {
  id: true,
  medicationId: true,
  scheduledAt: true,
  effectiveAt: true,
  status: true,
  snoozeCount: true,
  resolvedAt: true,
  medication: {
    select: {
      name: true,
      dosage: true,
      instructions: true,
      treatmentId: true,
      treatment: { select: { diagnosisName: true } },
    },
  },
} as const;

type Row = {
  id: string;
  medicationId: string;
  scheduledAt: Date;
  effectiveAt: Date;
  status: Dose['status'];
  snoozeCount: number;
  resolvedAt: Date | null;
  medication: {
    name: string;
    dosage: string;
    instructions: string | null;
    treatmentId: string;
    treatment: { diagnosisName: string };
  };
};

@Injectable()
export class PrismaDoseRepository implements DoseRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  async findOwned(userId: string, id: string): Promise<Dose | null> {
    const row = await this.prisma.doseEvent.findFirst({
      where: { id, medication: { treatment: { patientUserId: userId } } },
      select: COLUMNS,
    });
    return row && toDose(row);
  }

  async apply(id: string, expected: DoseVersion, change: DoseChange): Promise<boolean> {
    const data =
      change.kind === 'resolve'
        ? { status: change.status, resolvedAt: change.resolvedAt, nextNotifyAt: null }
        : {
            status: 'SNOOZED' as const,
            effectiveAt: change.effectiveAt,
            nextNotifyAt: change.effectiveAt,
            reminderCount: 0,
            snoozeCount: change.snoozeCount,
          };
    const { count } = await this.prisma.doseEvent.updateMany({
      where: { id, status: expected.status, effectiveAt: expected.effectiveAt },
      data,
    });
    return count === 1;
  }

  async listForDay(userId: string, from: Date, to: Date, openSince: Date): Promise<Dose[]> {
    const rows = await this.prisma.doseEvent.findMany({
      where: {
        medication: {
          treatment: { patientUserId: userId, status: { not: TreatmentStatus.CANCELLED } },
        },
        scheduledAt: { lt: to },
        OR: [
          { scheduledAt: { gte: from } },
          { status: { in: [...OPEN_DOSE_STATUSES] }, scheduledAt: { gte: openSince } },
        ],
      },
      select: COLUMNS,
      orderBy: [{ scheduledAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map(toDose);
  }
}

function toDose({ medication, ...dose }: Row): Dose {
  return {
    ...dose,
    treatmentId: medication.treatmentId,
    diagnosisName: medication.treatment.diagnosisName,
    medicationName: medication.name,
    dosage: medication.dosage,
    instructions: medication.instructions,
  };
}
