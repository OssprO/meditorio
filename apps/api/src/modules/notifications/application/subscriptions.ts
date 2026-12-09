import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from '../../../platform/clock/clock.js';
import { UnavailableError } from '../../../shared/errors.js';
import {
  type NewSubscription,
  PUSH_SENDER,
  type PushDevice,
  PUSH_SUBSCRIPTION_REPOSITORY,
  type PushSender,
  type PushSubscriptionRepository,
  testNotificationPayload,
} from '../domain/push.js';
import { PushNotifier } from './push-notifier.js';

/** A user's devices with notifications on: `/api/notifications`. */
@Injectable()
export class Subscriptions {
  constructor(
    @Inject(PUSH_SUBSCRIPTION_REPOSITORY)
    private readonly subscriptions: PushSubscriptionRepository,
    @Inject(PUSH_SENDER) private readonly sender: PushSender,
    @Inject(PushNotifier) private readonly notifier: PushNotifier,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** What the browser subscribes with. */
  publicKey(): string {
    if (this.sender.publicKey === null) throw notConfigured();
    return this.sender.publicKey;
  }

  /** Returns the device's id. */
  subscribe(userId: string, subscription: NewSubscription): Promise<string> {
    return this.subscriptions.save(userId, subscription);
  }

  unsubscribe(userId: string, endpoint: string): Promise<void> {
    return this.subscriptions.remove(userId, endpoint);
  }

  /** From the profile: turns notifications off on another of the user's devices. */
  removeDevice(userId: string, id: string): Promise<void> {
    return this.subscriptions.removeById(userId, id);
  }

  devices(userId: string): Promise<PushDevice[]> {
    return this.subscriptions.listDevices(userId);
  }

  /** «Probar notificación». Returns how many devices it went to. */
  sendTest(userId: string): Promise<number> {
    if (!this.notifier.enabled) throw notConfigured();
    return this.notifier.notify(userId, testNotificationPayload(this.clock.now()), {
      ttlSeconds: 60,
      urgency: 'high',
    });
  }
}

function notConfigured(): UnavailableError {
  return new UnavailableError('PUSH_NOT_CONFIGURED', 'This server has no VAPID keys');
}
