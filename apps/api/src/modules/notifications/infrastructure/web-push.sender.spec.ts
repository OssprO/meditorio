import { Logger } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WebPushError } from 'web-push';
import type { AppConfig } from '../../../platform/config/config.module.js';
import { testNotificationPayload } from '../domain/push.js';
import { WebPushSender } from './web-push.sender.js';

const send = vi.hoisted(() => vi.fn<() => Promise<unknown>>());
vi.mock('web-push', async (original) => ({
  ...(await original<typeof import('web-push')>()),
  sendNotification: send,
  setVapidDetails: vi.fn(),
}));

const config = (keys: boolean) =>
  ({
    get: (key: string) =>
      ({
        VAPID_PUBLIC_KEY: keys ? 'public' : undefined,
        VAPID_PRIVATE_KEY: keys ? 'private' : undefined,
        VAPID_SUBJECT: 'mailto:admin@osspro.site',
      })[key],
  }) as unknown as AppConfig;

const device = {
  id: 's1',
  endpoint: 'https://fcm.googleapis.com/fcm/send/secret-capability',
  p256dh: 'k',
  auth: 'a',
};
const delivery = { ttlSeconds: 600, urgency: 'high', topic: 'abc' } as const;

describe('WebPushSender', () => {
  afterEach(() => vi.restoreAllMocks());

  it('is off without VAPID keys', () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    expect(new WebPushSender(config(false)).publicKey).toBeNull();
  });

  it('sends with the delivery options', async () => {
    send.mockResolvedValueOnce({});
    const sender = new WebPushSender(config(true));
    await expect(sender.send(device, testNotificationPayload(new Date()), delivery)).resolves.toBe(
      'sent',
    );
    expect(send).toHaveBeenCalledWith(
      { endpoint: device.endpoint, keys: { p256dh: 'k', auth: 'a' } },
      expect.any(String),
      { TTL: 600, urgency: 'high', topic: 'abc' },
    );
  });

  it('reports gone subscriptions, and other failures without the endpoint', async () => {
    const sender = new WebPushSender(config(true));
    const payload = testNotificationPayload(new Date());
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    for (const status of [404, 410]) {
      send.mockRejectedValueOnce(new WebPushError('gone', status, {}, '', device.endpoint));
      await expect(sender.send(device, payload, delivery)).resolves.toBe('gone');
    }
    expect(warn).not.toHaveBeenCalled();

    send.mockRejectedValueOnce(new WebPushError('Server error', 500, {}, '', device.endpoint));
    await expect(sender.send(device, payload, delivery)).resolves.toBe('failed');
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret-capability');
    expect(warn.mock.calls[0]?.[0]).toMatchObject({
      status: 500,
      pushService: 'fcm.googleapis.com',
    });
  });

  it('drops subscriptions made with another VAPID key, and says so', async () => {
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const sender = new WebPushSender(config(true));
    send.mockRejectedValueOnce(new WebPushError('Forbidden', 403, {}, '', device.endpoint));
    await expect(sender.send(device, testNotificationPayload(new Date()), delivery)).resolves.toBe(
      'gone',
    );
    expect(warn.mock.calls[0]?.[0]).toMatchObject({ status: 403 });
    expect(JSON.stringify(warn.mock.calls)).not.toContain('secret-capability');
  });
});
