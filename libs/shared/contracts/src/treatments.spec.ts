import { describe, expect, it } from 'vitest';
import { pushSubscriptionRequestSchema } from './notifications.js';
import {
  createTreatmentRequestSchema,
  type CreateTreatmentRequest,
  updateTreatmentRequestSchema,
} from './treatments.js';

const request: CreateTreatmentRequest = {
  diagnosisName: '  Faringitis ',
  notes: '',
  startAt: '2026-12-08T08:00:00-06:00',
  medications: [
    {
      name: 'Amoxicilina',
      dosage: '1 cápsula',
      scheduleMode: 'INTERVAL',
      intervalHours: 8,
      durationDays: 7,
    },
    {
      name: 'Loratadina',
      dosage: '1 tableta',
      instructions: '  ',
      scheduleMode: 'FIXED_TIMES',
      firstDoseAt: '2026-12-08T21:00:00-06:00',
      fixedTimes: ['21:00', '09:00', '09:00'],
      durationDays: 10,
    },
  ],
};

describe('createTreatmentRequestSchema', () => {
  it('trims text, turns empty text into null and defaults the first dose to the start', () => {
    const parsed = createTreatmentRequestSchema.parse(request);
    expect(parsed).toMatchObject({ diagnosisName: 'Faringitis', notes: null });
    expect(parsed.medications[0]).toMatchObject({
      firstDoseAt: '2026-12-08T08:00:00-06:00',
      instructions: null,
    });
    expect(parsed.medications[1]).toMatchObject({
      firstDoseAt: '2026-12-08T21:00:00-06:00',
      instructions: null,
      fixedTimes: ['09:00', '21:00'],
    });
  });

  it('caps the doses of each medication and the number of medications', () => {
    const result = createTreatmentRequestSchema.safeParse({
      ...request,
      medications: [{ ...request.medications[0], intervalHours: 1, durationDays: 200 }],
    });
    expect(result.error?.issues.map((i) => i.path.join('.'))).toEqual([
      'medications.0.durationDays',
    ]);
    const tooMany = { ...request, medications: Array(21).fill(request.medications[0]) };
    expect(createTreatmentRequestSchema.safeParse(tooMany).success).toBe(false);
    expect(createTreatmentRequestSchema.safeParse({ ...request, medications: [] }).success).toBe(
      false,
    );
  });
});

describe('updateTreatmentRequestSchema', () => {
  const id = '0b9f3b5e-8e2a-4c47-9d1a-2f7a9c1e4b6d';
  it('accepts ids of existing medications, once each', () => {
    const withId = { ...request.medications[0], id };
    expect(
      updateTreatmentRequestSchema.parse({ ...request, medications: [withId] }).medications[0],
    ).toMatchObject({ id });
    const twice = updateTreatmentRequestSchema.safeParse({
      ...request,
      medications: [withId, withId],
    });
    expect(twice.error?.issues[0]).toMatchObject({ message: 'A medication appears twice' });
  });
});

describe('pushSubscriptionRequestSchema', () => {
  it('wants an https endpoint and both keys', () => {
    const subscription = {
      endpoint: 'https://fcm.googleapis.com/fcm/send/x',
      expirationTime: null,
      keys: { p256dh: 'k', auth: 'a' },
    };
    expect(pushSubscriptionRequestSchema.safeParse(subscription).success).toBe(true);
    expect(
      pushSubscriptionRequestSchema.safeParse({ ...subscription, endpoint: 'http://x.example' })
        .success,
    ).toBe(false);
  });
});
