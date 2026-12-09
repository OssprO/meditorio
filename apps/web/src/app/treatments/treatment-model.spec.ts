import type { TreatmentDto } from '@meditorio/contracts';
import { createTreatmentRequestSchema, updateTreatmentRequestSchema } from '@meditorio/contracts';
import {
  emptyMedication,
  type MedicationModel,
  modelFromTreatment,
  newTreatmentModel,
  previewSchedule,
  toTreatmentRequest,
  type TreatmentModel,
} from './treatment-model';

const progress = { total: 0, taken: 0, skipped: 0, missed: 0, open: 0, percent: 0 };

function medication(changes: Partial<MedicationModel>): MedicationModel {
  return { ...emptyMedication(), name: 'Med', dosage: '1', ...changes };
}

describe('the treatment form model', () => {
  it('starts now in the user’s zone, which may not be the phone’s', () => {
    const model = newTreatmentModel('Asia/Tokyo', new Date('2026-12-08T23:30:45Z'));
    expect(model.start).toBe('2026-12-09T08:30');
    expect(model.medications).toHaveLength(1);
  });

  it('turns local times into instants with the offset of the user’s zone', () => {
    const model: TreatmentModel = {
      diagnosisName: 'Gripe',
      notes: '',
      start: '2026-12-08T08:00',
      medications: [
        medication({ intervalHours: 8, durationDays: 7 }),
        medication({
          id: '7b0c4b0e-3a51-4a6a-9a52-0a6b1c1f3b11',
          scheduleMode: 'FIXED_TIMES',
          fixedTimes: ['08:00', '20:00'],
          firstDose: '2026-12-09T20:00',
        }),
      ],
    };
    const request = toTreatmentRequest(model, 'America/Mexico_City');
    expect(request.startAt).toBe('2026-12-08T08:00:00-06:00');
    expect(request.medications[0]).toMatchObject({ scheduleMode: 'INTERVAL', intervalHours: 8 });
    expect(request.medications[0]).not.toHaveProperty('firstDoseAt');
    expect(request.medications[0]).not.toHaveProperty('id');
    expect(request.medications[1]).toMatchObject({
      id: '7b0c4b0e-3a51-4a6a-9a52-0a6b1c1f3b11',
      fixedTimes: ['08:00', '20:00'],
      firstDoseAt: '2026-12-09T20:00:00-06:00',
    });
    expect(updateTreatmentRequestSchema.safeParse(request).success).toBe(true);
  });

  it('previews five mixed medications with the same engine as the API', () => {
    const model: TreatmentModel = {
      diagnosisName: 'Caso del SPEC',
      notes: '',
      start: '2026-12-08T08:00',
      medications: [
        medication({ intervalHours: 8, durationDays: 7 }),
        medication({ intervalHours: 12, durationDays: 10 }),
        medication({
          scheduleMode: 'FIXED_TIMES',
          fixedTimes: ['08:00', '20:00'],
          durationDays: 5,
        }),
        medication({ scheduleMode: 'FIXED_TIMES', fixedTimes: ['09:00'], durationDays: 14 }),
        medication({ intervalHours: 24, durationDays: 3 }),
      ],
    };
    const preview = previewSchedule(model, 'America/Mexico_City', 3);
    expect(preview.medications.map((m) => m?.doses)).toEqual([21, 20, 10, 14, 3]);
    expect(preview.total).toBe(68);
    expect(preview.endAt?.toISOString()).toBe('2026-12-21T15:00:00.000Z');
    expect(preview.next.map((dose) => dose.at.toISOString())).toEqual([
      '2026-12-08T14:00:00.000Z',
      '2026-12-08T14:00:00.000Z',
      '2026-12-08T14:00:00.000Z',
    ]);
  });

  it('previews nothing for a medication still being filled in', () => {
    const model: TreatmentModel = {
      ...newTreatmentModel('UTC'),
      medications: [medication({ scheduleMode: 'FIXED_TIMES', fixedTimes: [] })],
    };
    const preview = previewSchedule(model, 'UTC');
    expect(preview.medications).toEqual([null]);
    expect(preview.endAt).toBeNull();
    expect(createTreatmentRequestSchema.safeParse(toTreatmentRequest(model, 'UTC')).success).toBe(
      false,
    );
  });

  it('edits only the current medications, keeping their ids and first doses', () => {
    const treatment: TreatmentDto = {
      id: 't1',
      diagnosisName: 'Gripe',
      notes: null,
      startAt: '2026-12-08T14:00:00Z',
      endAt: '2026-12-15T06:00:00Z',
      status: 'ACTIVE',
      progress,
      medications: [
        {
          id: 'm1',
          name: 'Amoxicilina',
          dosage: '500 mg',
          instructions: null,
          scheduleMode: 'INTERVAL',
          firstDoseAt: '2026-12-08T14:00:00Z',
          durationDays: 7,
          intervalHours: 8,
          fixedTimes: [],
          endedAt: null,
          progress,
        },
        {
          id: 'm2',
          name: 'Quitado',
          dosage: '1',
          instructions: null,
          scheduleMode: 'FIXED_TIMES',
          firstDoseAt: '2026-12-08T14:00:00Z',
          durationDays: 3,
          intervalHours: null,
          fixedTimes: ['08:00'],
          endedAt: '2026-12-09T00:00:00Z',
          progress,
        },
      ],
    };
    const model = modelFromTreatment(treatment, 'America/Mexico_City');
    expect(model.start).toBe('2026-12-08T08:00');
    expect(model.notes).toBe('');
    expect(model.medications).toEqual([
      expect.objectContaining({ id: 'm1', firstDose: '2026-12-08T08:00', intervalHours: 8 }),
    ]);
  });
});
