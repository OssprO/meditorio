import { describe, expect, it } from 'vitest';
import { actionLinkPath, doseNotice, type DueDose } from './notices.js';

const dose: DueDose = {
  id: '0b9f3b5e-8e2a-4c47-9d1a-2f7a9c1e4b6d',
  userId: 'u1',
  timeZone: 'America/Mexico_City',
  medicationName: 'Amoxicilina 500 mg',
  dosage: '1 cápsula',
  diagnosisName: 'Faringitis',
  scheduledAt: new Date('2026-12-08T20:00:00Z'),
  effectiveAt: new Date('2026-12-08T20:10:00Z'),
  first: true,
  late: false,
};
const links = { take: '/take', snooze: '/snooze' };

describe('doseNotice', () => {
  it('shows the dose at its local time, with Tomada and Posponer as signed requests', () => {
    const { notification } = doseNotice(dose, links);
    expect(notification).toMatchObject({
      title: 'Hora de tu medicina: Amoxicilina 500 mg',
      body: '1 cápsula · Faringitis (14:00)',
      tag: `dose-${dose.id}`,
      renotify: true,
      requireInteraction: true,
      timestamp: dose.effectiveAt.getTime(),
      actions: [
        { action: 'take', title: 'Tomada' },
        { action: 'snooze', title: 'Posponer 10 min' },
      ],
    });
    expect(notification.data).toEqual({
      url: `/today?doseId=${dose.id}`,
      doseId: dose.id,
      onActionClick: {
        default: { operation: 'navigateLastFocusedOrOpen', url: `/today?doseId=${dose.id}` },
        take: { operation: 'sendRequest', url: '/take' },
        snooze: { operation: 'sendRequest', url: '/snooze' },
      },
    });
  });

  it('says when it is a reminder, or late', () => {
    expect(doseNotice({ ...dose, first: false }, links).notification.title).toBe(
      'Recordatorio: Amoxicilina 500 mg',
    );
    expect(doseNotice({ ...dose, late: true }, links).notification.title).toBe(
      'Toma atrasada: Amoxicilina 500 mg',
    );
  });
});

describe('actionLinkPath', () => {
  it('escapes the token', () => {
    expect(actionLinkPath('d1', 'take', 'a+b/c=')).toBe(
      '/api/doses/d1/actions/take?t=a%2Bb%2Fc%3D',
    );
  });
});
