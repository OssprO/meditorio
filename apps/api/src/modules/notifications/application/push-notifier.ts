import { Inject, Injectable } from '@nestjs/common';
import type { PushPayload } from '@meditorio/contracts';
import {
  PUSH_SENDER,
  PUSH_SUBSCRIPTION_REPOSITORY,
  type PushDelivery,
  type PushSender,
  type PushSubscriptionRepository,
} from '../domain/push.js';

/** Sends a message to every device of a user, and forgets the devices that are gone. */
@Injectable()
export class PushNotifier {
  constructor(
    @Inject(PUSH_SUBSCRIPTION_REPOSITORY)
    private readonly subscriptions: PushSubscriptionRepository,
    @Inject(PUSH_SENDER) private readonly sender: PushSender,
  ) {}

  /** False without VAPID keys. */
  get enabled(): boolean {
    return this.sender.publicKey !== null;
  }

  /** How many devices the push service accepted the message for. */
  async notify(userId: string, payload: PushPayload, delivery: PushDelivery): Promise<number> {
    const devices = await this.subscriptions.listForUser(userId);
    const results = await Promise.all(
      devices.map(async (device) => {
        const result = await this.sender.send(device, payload, delivery);
        if (result === 'gone') await this.subscriptions.delete(device.id);
        return result;
      }),
    );
    return results.filter((result) => result === 'sent').length;
  }
}
