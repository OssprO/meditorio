import type { PushPayload } from '@meditorio/contracts';

/** A browser's push subscription, as stored. */
export interface StoredSubscription {
  readonly id: string;
  /** The push service URL. Whoever has it can message the device: never log it whole. */
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

export interface NewSubscription {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
  readonly userAgent: string | null;
}

/** A subscription as the user sees it in their profile: no endpoint, no keys. */
export interface PushDevice {
  readonly id: string;
  readonly userAgent: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface PushSubscriptionRepository {
  /**
   * By endpoint: a device signed in to another account now belongs to this one. Returns the
   * subscription's id.
   */
  save(userId: string, subscription: NewSubscription): Promise<string>;
  /** Only the user's own; a missing one is fine. */
  remove(userId: string, endpoint: string): Promise<void>;
  /** Only the user's own; a missing one is fine. */
  removeById(userId: string, id: string): Promise<void>;
  listForUser(userId: string): Promise<StoredSubscription[]>;
  /** Most recently subscribed first. */
  listDevices(userId: string): Promise<PushDevice[]>;
  delete(id: string): Promise<void>;
}

/** How the push service should deliver a message (RFC 8030). */
export interface PushDelivery {
  /** Discarded if the phone stays unreachable this long. */
  readonly ttlSeconds: number;
  /** `high` wakes an Android phone from Doze. */
  readonly urgency: 'normal' | 'high';
  /** A newer message with the same topic replaces one not yet delivered. */
  readonly topic?: string;
}

/**
 * `gone`: the subscription no longer exists (404/410) or was made with another VAPID key (403),
 * and must be deleted.
 */
export type PushResult = 'sent' | 'gone' | 'failed';

export interface PushSender {
  /** Null when the server has no VAPID keys: nothing can be sent. */
  readonly publicKey: string | null;
  send(
    subscription: StoredSubscription,
    payload: PushPayload,
    delivery: PushDelivery,
  ): Promise<PushResult>;
}

export const PUSH_SUBSCRIPTION_REPOSITORY = Symbol('PushSubscriptionRepository');
export const PUSH_SENDER = Symbol('PushSender');

export const ICON_URL = '/icons/icon-192.png';
export const BADGE_URL = '/icons/badge-72.png';

/** «Probar notificación»: proves the phone gets pushes, even with the app closed. */
export function testNotificationPayload(now: Date): PushPayload {
  return {
    notification: {
      title: 'Meditorio: notificación de prueba',
      body: 'Los avisos funcionan en este dispositivo.',
      icon: ICON_URL,
      badge: BADGE_URL,
      vibrate: [200, 100, 200],
      tag: 'meditorio-test',
      renotify: true,
      timestamp: now.getTime(),
      data: {
        url: '/',
        onActionClick: { default: { operation: 'navigateLastFocusedOrOpen', url: '/' } },
      },
    },
  };
}
