import { Inject, Injectable } from '@nestjs/common';
import { DoseStatus, OPEN_DOSE_STATUSES, TreatmentStatus } from '@meditorio/contracts';
import type { Prisma } from '../../../platform/prisma/generated/client.js';
import { PrismaService } from '../../../platform/prisma/prisma.service.js';
import {
  type EditableTreatment,
  type MedicationPlan,
  type NewDose,
  type NewMedication,
  type NewTreatment,
  tallyDoses,
  type TreatmentDetail,
  type TreatmentEdit,
  type TreatmentRepository,
  type TreatmentSummary,
} from '../domain/treatment.js';

const TREATMENT_COLUMNS = {
  id: true,
  patientUserId: true,
  diagnosisName: true,
  notes: true,
  startAt: true,
  endAt: true,
  status: true,
} as const;

const MEDICATION_COLUMNS = {
  id: true,
  name: true,
  dosage: true,
  instructions: true,
  scheduleMode: true,
  firstDoseAt: true,
  durationDays: true,
  intervalHours: true,
  fixedTimes: true,
  endedAt: true,
} as const;

/** In the order they were added. */
const MEDICATION_ORDER = [{ createdAt: 'asc' }, { id: 'asc' }] as const;

/** Big treatments write thousands of doses: more room than Prisma's 5 s default. */
const WRITE_TRANSACTION = { timeout: 30_000 } as const;

type Tx = Prisma.TransactionClient;

@Injectable()
export class PrismaTreatmentRepository implements TreatmentRepository {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  create(treatment: NewTreatment): Promise<string> {
    return this.prisma.$transaction(async (tx) => {
      const { id } = await tx.treatment.create({
        data: {
          patientUserId: treatment.userId,
          createdByUserId: treatment.userId,
          diagnosisName: treatment.diagnosisName,
          notes: treatment.notes,
          startAt: treatment.startAt,
          endAt: treatment.endAt,
        },
        select: { id: true },
      });
      for (const medication of treatment.medications) {
        await addMedication(tx, id, medication);
      }
      return id;
    }, WRITE_TRANSACTION);
  }

  async findDetail(userId: string, id: string): Promise<TreatmentDetail | null> {
    const treatment = await this.prisma.treatment.findFirst({
      where: { id, patientUserId: userId },
      select: {
        ...TREATMENT_COLUMNS,
        medications: { select: MEDICATION_COLUMNS, orderBy: [...MEDICATION_ORDER] },
      },
    });
    if (!treatment) return null;
    const byMedication = await this.countsByMedication(treatment.medications.map((m) => m.id));
    const medications = treatment.medications.map((medication) => ({
      ...medication,
      counts: tallyDoses(byMedication.get(medication.id) ?? []),
    }));
    return {
      ...treatment,
      medications,
      counts: tallyDoses(medications.flatMap((m) => byMedication.get(m.id) ?? [])),
    };
  }

  async list(userId: string, status?: TreatmentStatus): Promise<TreatmentSummary[]> {
    const treatments = await this.prisma.treatment.findMany({
      where: { patientUserId: userId, ...(status && { status }) },
      select: { ...TREATMENT_COLUMNS, medications: { select: { id: true } } },
      orderBy: [{ startAt: 'desc' }, { id: 'asc' }],
    });
    const byMedication = await this.countsByMedication(
      treatments.flatMap((t) => t.medications.map((m) => m.id)),
    );
    return treatments.map(({ medications, ...treatment }) => ({
      ...treatment,
      counts: tallyDoses(medications.flatMap((m) => byMedication.get(m.id) ?? [])),
    }));
  }

  edit(
    userId: string,
    id: string,
    plan: (current: EditableTreatment) => TreatmentEdit,
    now: Date,
  ): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      if (!(await lockTreatment(tx, userId, id))) return false;
      const current = await tx.treatment.findUniqueOrThrow({
        where: { id },
        select: {
          ...TREATMENT_COLUMNS,
          medications: {
            where: { endedAt: null },
            select: {
              ...MEDICATION_COLUMNS,
              doses: {
                select: { id: true, scheduledAt: true, status: true },
                orderBy: { scheduledAt: 'asc' },
              },
            },
            orderBy: [...MEDICATION_ORDER],
          },
        },
      });
      const { medications, ...treatment } = current;
      const edit = plan({ treatment, medications });

      await tx.treatment.update({ where: { id }, data: edit.details });
      for (const change of edit.update) {
        await tx.medication.update({ where: { id: change.id }, data: planColumns(change.plan) });
        await tx.doseEvent.deleteMany({ where: { id: { in: [...change.removeDoseIds] } } });
        await addDoses(tx, change.id, change.createDoses);
      }
      for (const medication of edit.add) await addMedication(tx, id, medication);
      for (const ended of edit.end) {
        await tx.medication.update({ where: { id: ended.id }, data: { endedAt: now } });
        await tx.doseEvent.deleteMany({ where: { id: { in: [...ended.removeDoseIds] } } });
        await tx.doseEvent.updateMany({
          where: { id: { in: [...ended.skipDoseIds] }, status: { in: [...OPEN_DOSE_STATUSES] } },
          data: { status: DoseStatus.SKIPPED, resolvedAt: now, nextNotifyAt: null },
        });
      }
      await tx.medication.deleteMany({ where: { id: { in: [...edit.drop] }, treatmentId: id } });

      const last = await tx.doseEvent.aggregate({
        where: { medication: { treatmentId: id } },
        _max: { scheduledAt: true },
      });
      await tx.treatment.update({
        where: { id },
        data: { endAt: last._max.scheduledAt ?? edit.details.startAt },
      });
      return true;
    }, WRITE_TRANSACTION);
  }

  cancel(userId: string, id: string, now: Date): Promise<TreatmentStatus | null> {
    return this.prisma.$transaction(async (tx) => {
      const status = await lockTreatment(tx, userId, id);
      if (status === TreatmentStatus.ACTIVE) {
        await tx.treatment.update({ where: { id }, data: { status: TreatmentStatus.CANCELLED } });
        await tx.doseEvent.updateMany({
          where: { medication: { treatmentId: id }, status: { in: [...OPEN_DOSE_STATUSES] } },
          data: { status: DoseStatus.SKIPPED, resolvedAt: now, nextNotifyAt: null },
        });
      }
      return status;
    });
  }

  /** The cascades take its medications and doses; the user's own rows only. */
  async delete(userId: string, id: string): Promise<boolean> {
    const { count } = await this.prisma.treatment.deleteMany({
      where: { id, patientUserId: userId },
    });
    return count > 0;
  }

  /** `[status, count]` pairs of each medication's doses. */
  private async countsByMedication(
    medicationIds: string[],
  ): Promise<Map<string, [DoseStatus, number][]>> {
    const groups = await this.prisma.doseEvent.groupBy({
      by: ['medicationId', 'status'],
      where: { medicationId: { in: medicationIds } },
      _count: { _all: true },
    });
    const result = new Map<string, [DoseStatus, number][]>();
    for (const group of groups) {
      const entries = result.get(group.medicationId) ?? [];
      entries.push([group.status, group._count._all]);
      result.set(group.medicationId, entries);
    }
    return result;
  }
}

/**
 * Locks the user's treatment row until the transaction ends, so two edits (or an edit and a
 * cancel) never interleave. Returns its status, or null when the user has no such treatment.
 */
async function lockTreatment(tx: Tx, userId: string, id: string): Promise<TreatmentStatus | null> {
  const rows = await tx.$queryRaw<{ status: TreatmentStatus }[]>`
    SELECT status::text AS status FROM treatment
    WHERE id = ${id}::uuid AND patient_user_id = ${userId}::uuid
    FOR UPDATE`;
  return rows[0]?.status ?? null;
}

function planColumns(plan: MedicationPlan) {
  return {
    name: plan.name,
    dosage: plan.dosage,
    instructions: plan.instructions,
    scheduleMode: plan.scheduleMode,
    firstDoseAt: plan.firstDoseAt,
    durationDays: plan.durationDays,
    intervalHours: plan.intervalHours,
    fixedTimes: [...plan.fixedTimes],
  };
}

async function addMedication(tx: Tx, treatmentId: string, medication: NewMedication) {
  const { id } = await tx.medication.create({
    data: { treatmentId, ...planColumns(medication) },
    select: { id: true },
  });
  await addDoses(tx, id, medication.doses);
}

async function addDoses(tx: Tx, medicationId: string, doses: readonly NewDose[]) {
  if (doses.length === 0) return;
  await tx.doseEvent.createMany({
    data: doses.map((dose) => ({
      medicationId,
      scheduledAt: dose.scheduledAt,
      effectiveAt: dose.scheduledAt,
      nextNotifyAt: dose.nextNotifyAt,
    })),
  });
}
