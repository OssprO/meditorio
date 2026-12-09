import { Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { PushPayload } from '@meditorio/contracts';
import { sendNotification, setVapidDetails, WebPushError } from 'web-push';
import type { AppConfig } from '../../../platform/config/config.module.js';
import type { PushDelivery, PushResult, PushSender, StoredSubscription } from '../domain/push.js';

/** Web Push with VAPID (`web-push`). Malformed keys stop the API at boot. */
@Injectable()
export class WebPushSender implements PushSender {
  private readonly logger = new Logger(WebPushSender.name);
  readonly publicKey: string | null;

  constructor(@Inject(ConfigService) config: AppConfig) {
    const publicKey = config.get('VAPID_PUBLIC_KEY', { infer: true });
    const privateKey = config.get('VAPID_PRIVATE_KEY', { infer: true });
    if (publicKey && privateKey) {
      setVapidDetails(config.get('VAPID_SUBJECT', { infer: true }), publicKey, privateKey);
      this.publicKey = publicKey;
    } else {
      this.publicKey = null;
      this.logger.warn('No VAPID keys: push notifications are off');
    }
  }

  async send(
    subscription: StoredSubscription,
    payload: PushPayload,
    delivery: PushDelivery,
  ): Promise<PushResult> {
    try {
      await sendNotification(
        {
          endpoint: subscription.endpoint,
          keys: { p256dh: subscription.p256dh, auth: subscription.auth },
        },
        JSON.stringify(payload),
        {
          TTL: delivery.ttlSeconds,
          urgency: delivery.urgency,
          ...(delivery.topic !== undefined && { topic: delivery.topic }),
        },
      );
      return 'sent';
    } catch (error) {
      const status = error instanceof WebPushError ? error.statusCode : undefined;
      if (status === 404 || status === 410) return 'gone';
      // 403: the subscription was made with another VAPID key (the pair was rotated) and will
      // never accept ours. The phone subscribes again with the new key the next time the app
      // opens (PushNotifications). Logged, because a broken key of our own looks the same.
      if (status === 403) {
        this.logger.warn(
          { status, pushService: new URL(subscription.endpoint).host },
          'Push subscription rejects this VAPID key: deleting it',
        );
        return 'gone';
      }
      // The endpoint is a capability URL, and WebPushError carries it: log only its host.
      this.logger.warn(
        {
          status,
          pushService: new URL(subscription.endpoint).host,
          reason: error instanceof Error ? error.message : String(error),
        },
        'Push not delivered',
      );
      return 'failed';
    }
  }
}
