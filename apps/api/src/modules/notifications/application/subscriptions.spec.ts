import { beforeEach, describe, expect, it } from 'vitest';
import { FakeClock, FakePushSender, InMemorySubscriptions } from '../../../testing/fakes.js';
import { PushNotifier } from './push-notifier.js';
import { Subscriptions } from './subscriptions.js';

describe('Subscriptions', () => {
  const phone = { endpoint: 'https://push.example/phone', p256dh: 'k', auth: 'a', userAgent: 'UA' };
  let repository: InMemorySubscriptions;
  let sender: FakePushSender;
  let subscriptions: Subscriptions;

  beforeEach(() => {
    repository = new InMemorySubscriptions();
    sender = new FakePushSender();
    subscriptions = new Subscriptions(
      repository,
      sender,
      new PushNotifier(repository, sender),
      new FakeClock(),
    );
  });

  it('gives the browser the public key', () => {
    expect(subscriptions.publicKey()).toBe('public-key');
  });

  it('moves a device to whoever subscribed it last, and removes only your own', async () => {
    await subscriptions.subscribe('u1', phone);
    await subscriptions.subscribe('u2', phone);
    expect(await repository.listForUser('u1')).toEqual([]);

    await subscriptions.unsubscribe('u1', phone.endpoint);
    expect(await repository.listForUser('u2')).toHaveLength(1);
    await subscriptions.unsubscribe('u2', phone.endpoint);
    expect(repository.rows.size).toBe(0);
  });

  it('sends a test notification to every device', async () => {
    await subscriptions.subscribe('u1', phone);
    await expect(subscriptions.sendTest('u1')).resolves.toBe(1);
    expect(sender.sent[0]?.payload.notification.title).toBe('Meditorio: notificación de prueba');
  });

  it('answers 503 when the server has no VAPID keys', () => {
    sender.publicKey = null;
    expect(() => subscriptions.publicKey()).toThrow(
      expect.objectContaining({ code: 'PUSH_NOT_CONFIGURED', status: 503 }),
    );
    expect(() => subscriptions.sendTest('u1')).toThrow(
      expect.objectContaining({ code: 'PUSH_NOT_CONFIGURED' }),
    );
  });
});
