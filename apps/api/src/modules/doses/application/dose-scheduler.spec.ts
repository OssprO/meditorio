import { Logger } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  FakeActionTokens,
  FakeClock,
  FakeDispatch,
  FakePushSender,
  InMemorySubscriptions,
} from '../../../testing/fakes.js';
import { PushNotifier } from '../../notifications/application/push-notifier.js';
import type { DueDose } from '../domain/notices.js';
import { DISPATCH_BATCH, DoseScheduler, tickMinute } from './dose-scheduler.js';

const due = (id: string, userId = 'u1'): DueDose => ({
  id,
  userId,
  timeZone: 'UTC',
  medicationName: 'Amoxicilina',
  dosage: '1 cápsula',
  diagnosisName: 'Faringitis',
  scheduledAt: new Date('2026-12-08T12:00:00Z'),
  effectiveAt: new Date('2026-12-08T12:00:00Z'),
  first: true,
  late: false,
});

describe('tickMinute', () => {
  it('is the minute a timer meant, a little early or late', () => {
    const minute = new Date('2026-12-08T14:00:00Z');
    expect(tickMinute(new Date('2026-12-08T13:59:59.998Z'))).toEqual(minute);
    expect(tickMinute(new Date('2026-12-08T14:00:00.040Z'))).toEqual(minute);
    expect(tickMinute(new Date('2026-12-08T14:00:58.000Z'))).toEqual(minute);
  });
});

describe('DoseScheduler', () => {
  let dispatch: FakeDispatch;
  let sender: FakePushSender;
  let tokens: FakeActionTokens;
  let clock: FakeClock;
  let scheduler: DoseScheduler;

  beforeEach(async () => {
    tokens = new FakeActionTokens();
    clock = new FakeClock();
    dispatch = new FakeDispatch();
    sender = new FakePushSender();
    const subscriptions = new InMemorySubscriptions();
    await subscriptions.save('u1', {
      endpoint: 'https://push.example/phone',
      p256dh: 'k',
      auth: 'a',
      userAgent: null,
    });
    scheduler = new DoseScheduler(dispatch, tokens, new PushNotifier(subscriptions, sender), clock);
  });

  it('notifies each claimed dose with signed buttons, high urgency and a 10-minute TTL', async () => {
    const id = '0b9f3b5e-8e2a-4c47-9d1a-2f7a9c1e4b6d';
    dispatch.batches.push([due(id)]);
    await expect(scheduler.dispatchDue()).resolves.toBe(1);

    const [message] = sender.sent;
    expect(message?.delivery).toEqual({
      ttlSeconds: 600,
      urgency: 'high',
      topic: '0b9f3b5e8e2a4c479d1a2f7a9c1e4b6d',
    });
    const takeUrl = message?.payload.notification.data.onActionClick['take']?.url ?? '';
    const token = decodeURIComponent(takeUrl.split('?t=')[1] ?? '');
    expect(takeUrl.startsWith(`/api/doses/${id}/actions/take?t=`)).toBe(true);
    expect(JSON.parse(token.replace('signed:', ''))).toEqual({
      doseId: id,
      action: 'take',
      userId: 'u1',
      version: due(id).effectiveAt.getTime(),
    });
  });

  it('logs how late each notification left, without clinical data', async () => {
    const log = vi.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    clock.set(new Date('2026-12-08T12:00:00.850Z'));
    dispatch.batches.push([due('d1'), { ...due('d2'), first: false }]);
    await scheduler.dispatchDue();

    const entries = log.mock.calls.map(([entry]) => entry as Record<string, unknown>);
    expect(entries).toEqual([
      { doseId: 'd1', first: true, devices: 1, delayMs: 850 },
      { doseId: 'd2', first: false, devices: 1, delayMs: 850 },
    ]);
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/Amoxicilina|Faringitis|cápsula/);
  });

  it('keeps claiming while full batches come back', async () => {
    dispatch.batches.push(
      Array.from({ length: DISPATCH_BATCH }, (_, i) => due(`a${i}`)),
      [due('b')],
    );
    await expect(scheduler.dispatchDue()).resolves.toBe(DISPATCH_BATCH + 1);
    expect(dispatch.claims).toHaveLength(2);
  });

  it('claims with the whole minute of the tick', async () => {
    clock.set(new Date('2026-12-08T13:59:59.997Z'));
    await scheduler.dispatchDue();
    expect(dispatch.claims[0]?.now).toEqual(new Date('2026-12-08T14:00:00Z'));
  });

  it('goes on with the other doses when one fails', async () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const sign = tokens.sign.bind(tokens);
    tokens.sign = (claims) =>
      claims.doseId === 'bad' ? Promise.reject(new Error('boom')) : sign(claims);
    dispatch.batches.push([due('bad'), due('good')]);
    await expect(scheduler.dispatchDue()).resolves.toBe(2);
    expect(sender.sent.map((m) => m.payload.notification.data.doseId)).toEqual(['good']);
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it('never runs twice at once', async () => {
    let release = () => {};
    dispatch.gate = new Promise((resolve) => (release = resolve));
    const first = scheduler.dispatchDue();
    await expect(scheduler.dispatchDue()).resolves.toBe(0);
    release();
    await first;
    expect(dispatch.claims).toHaveLength(1);
  });

  it('does nothing without VAPID keys', async () => {
    sender.publicKey = null;
    dispatch.batches.push([due('x')]);
    await expect(scheduler.dispatchDue()).resolves.toBe(0);
    expect(dispatch.claims).toHaveLength(0);
  });
});
