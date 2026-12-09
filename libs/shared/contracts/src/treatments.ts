import { z } from 'zod';
import { type ScheduleMode, TreatmentStatus } from './enums.js';
import { MAX_DOSES_PER_MEDICATION, MAX_MEDICATIONS_PER_TREATMENT } from './rules.js';
import {
  fixedTimesScheduleSchema,
  intervalScheduleSchema,
  isoInstantSchema,
  scheduledDoseCount,
} from './schedule.js';

// Requests and responses of /api/treatments (SPEC.md §3.2 and §6, PLAN.md §2).

/** Empty text means «none». */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((value) => value || null);

const medicationFields = {
  name: z.string().trim().min(1).max(120),
  dosage: z.string().trim().min(1).max(80),
  instructions: optionalText(500),
  /** Defaults to the treatment's `startAt`. */
  firstDoseAt: isoInstantSchema.optional(),
};

/** In an edit, a medication with the id of one of the treatment's is that one, changed. */
const editFields = { id: z.uuid().optional() };

function medicationSchema<Extra extends z.ZodRawShape>(extra: Extra) {
  return z.discriminatedUnion('scheduleMode', [
    intervalScheduleSchema.extend({ ...medicationFields, ...extra }),
    fixedTimesScheduleSchema.extend({ ...medicationFields, ...extra }),
  ]);
}

function treatmentSchema<Medication extends z.ZodType<z.output<typeof medicationRequestSchema>>>(
  medication: Medication,
) {
  return z
    .object({
      diagnosisName: z.string().trim().min(1).max(120),
      notes: optionalText(1000),
      /** When the treatment starts; each medication's first dose defaults to it. */
      startAt: isoInstantSchema,
      medications: z.array(medication).min(1).max(MAX_MEDICATIONS_PER_TREATMENT),
    })
    .transform(({ medications, ...treatment }) => ({
      ...treatment,
      medications: medications.map((medication) => ({
        ...medication,
        firstDoseAt: medication.firstDoseAt ?? treatment.startAt,
      })),
    }))
    .superRefine(({ medications }, context) => {
      medications.forEach((medication, index) => {
        if (scheduledDoseCount(medication) > MAX_DOSES_PER_MEDICATION) {
          context.addIssue({
            code: 'custom',
            message: `A medication may have at most ${MAX_DOSES_PER_MEDICATION} doses`,
            path: ['medications', index, 'durationDays'],
          });
        }
      });
    });
}

export const medicationRequestSchema = medicationSchema({});
export const editMedicationRequestSchema = medicationSchema(editFields);

/** `POST /api/treatments`. */
export const createTreatmentRequestSchema = treatmentSchema(medicationRequestSchema);
export type CreateTreatmentRequest = z.input<typeof createTreatmentRequestSchema>;
export type CreateTreatmentCommand = z.output<typeof createTreatmentRequestSchema>;

/**
 * `PATCH /api/treatments/:id`: the whole treatment as it should be from now on. Medications
 * with an `id` are changed, those without one are added and the treatment's medications left
 * out are removed. Only future pending doses change (PLAN.md §0).
 */
export const updateTreatmentRequestSchema = treatmentSchema(
  editMedicationRequestSchema,
).superRefine(({ medications }, context) => {
  const ids = medications.flatMap((medication) => (medication.id ? [medication.id] : []));
  if (new Set(ids).size !== ids.length) {
    context.addIssue({
      code: 'custom',
      message: 'A medication appears twice',
      path: ['medications'],
    });
  }
});
export type UpdateTreatmentRequest = z.input<typeof updateTreatmentRequestSchema>;
export type UpdateTreatmentCommand = z.output<typeof updateTreatmentRequestSchema>;

/** `GET /api/treatments?status=`: every status when absent. */
export const listTreatmentsQuerySchema = z.object({
  status: z.enum(TreatmentStatus).optional(),
});

/** How far along a treatment, or one of its medications, is. */
export interface ProgressDto {
  total: number;
  taken: number;
  skipped: number;
  missed: number;
  /** Still waiting: pending or snoozed. */
  open: number;
  /** `taken / total`, 0–100, rounded down. */
  percent: number;
}

export interface MedicationDto {
  id: string;
  name: string;
  dosage: string;
  instructions: string | null;
  scheduleMode: ScheduleMode;
  firstDoseAt: string;
  durationDays: number;
  intervalHours: number | null;
  fixedTimes: string[];
  /** Set when an edit removed it; its history stays. */
  endedAt: string | null;
  progress: ProgressDto;
}

export interface TreatmentSummaryDto {
  id: string;
  diagnosisName: string;
  notes: string | null;
  startAt: string;
  /** The last dose of all its medications. */
  endAt: string;
  status: TreatmentStatus;
  progress: ProgressDto;
}

export interface TreatmentDto extends TreatmentSummaryDto {
  medications: MedicationDto[];
}
