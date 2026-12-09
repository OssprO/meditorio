import { describe, expect, it } from 'vitest';
import { FakePushSender, InMemorySubscriptions } from '../../../testing/fakes.js';
import { testNotificationPayload } from '../domain/push.js';
import { PushNotifier } from './push-notifier.js';

describe('PushNotifier', () => {
  it('sends to every device of the user and forgets the ones that are gone', async () => {
    const subscriptions = new InMemorySubscriptions();
    const device = (endpoint: string, userId = 'u1') =>
      subscriptions.save(userId, { endpoint, p256dh: 'k', auth: 'a', userAgent: null });
    await device('https://push.example/phone');
    await device('https://push.example/old-phone');
    await device('https://push.example/tablet');
    await device('https://push.example/someone-else', 'u2');
    const sender = new FakePushSender();
    sender.results.set('https://push.example/old-phone', 'gone');
    sender.results.set('https://push.example/tablet', 'failed');

    const notifier = new PushNotifier(subscriptions, sender);
    const payload = testNotificationPayload(new Date());
    await expect(notifier.notify('u1', payload, { ttlSeconds: 60, urgency: 'high' })).resolves.toBe(
      1,
    );

    expect(sender.sent).toHaveLength(3);
    expect((await subscriptions.listForUser('u1')).map((s) => s.endpoint)).toEqual([
      'https://push.example/phone',
      'https://push.example/tablet',
    ]);
  });
});
