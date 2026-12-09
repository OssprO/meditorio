import { z } from 'zod';

// /api/notifications (SPEC.md §5 and §6) and the push messages the service worker shows.

/** What `PushSubscription.toJSON()` gives in the browser. */
export const pushSubscriptionRequestSchema = z.object({
  endpoint: z.url({ protocol: /^https$/ }).max(2048),
  expirationTime: z.number().nullish(),
  keys: z.object({
    p256dh: z.string().min(1).max(256),
    auth: z.string().min(1).max(64),
  }),
});
export type PushSubscriptionRequest = z.input<typeof pushSubscriptionRequestSchema>;

export const deletePushSubscriptionRequestSchema = z.object({
  endpoint: z.url().max(2048),
});
export type DeletePushSubscriptionRequest = z.input<typeof deletePushSubscriptionRequestSchema>;

/** `POST /api/notifications/subscriptions`: the id this device has in the list below. */
export interface PushSubscriptionResponse {
  id: string;
}

/**
 * `GET /api/notifications/subscriptions`: the user's devices with notifications on. The
 * endpoint never leaves the server: whoever has it can message the device.
 */
export interface PushDeviceDto {
  id: string;
  /** The browser's User-Agent when it subscribed, to tell the devices apart. */
  userAgent: string | null;
  createdAt: string;
  /** The last time the device subscribed again (each app start does). */
  updatedAt: string;
}

export interface VapidPublicKeyResponse {
  publicKey: string;
}

/** `POST /api/notifications/test`. */
export interface TestNotificationResponse {
  /** The devices the push service accepted it for. */
  sent: number;
}

/**
 * What Angular's service worker does when a notification, or one of its buttons, is clicked.
 * `sendRequest` is a plain GET without credentials, which is why the buttons carry signed
 * links (PLAN.md §2.1).
 */
export interface NotificationClickAction {
  operation: 'openWindow' | 'focusLastFocusedOrOpen' | 'navigateLastFocusedOrOpen' | 'sendRequest';
  url?: string;
}

/** A push message, in the shape Angular's service worker shows. */
export interface PushPayload {
  notification: {
    title: string;
    body: string;
    icon: string;
    badge: string;
    vibrate?: number[];
    tag: string;
    renotify?: boolean;
    requireInteraction?: boolean;
    /** Milliseconds since the epoch: the time the notification is about. */
    timestamp?: number;
    actions?: { action: string; title: string }[];
    data: {
      /** Where the app opens; the dose is highlighted there. */
      url: string;
      doseId?: string;
      onActionClick: Record<string, NotificationClickAction>;
    };
  };
}
