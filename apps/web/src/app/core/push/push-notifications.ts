import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { SwPush } from '@angular/service-worker';
import type { PushPayload, PushSubscriptionRequest } from '@meditorio/contracts';
import { Api } from '../api/api';
import { Session } from '../auth/session';

export type PermissionState = NotificationPermission | 'unsupported';

/** A notification that arrived while the app was open. */
export type IncomingNotice = PushPayload['notification'];

function currentPermission(): PermissionState {
  return globalThis.Notification?.permission ?? 'unsupported';
}

function base64UrlBytes(value: string): Uint8Array {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(base64.padEnd(Math.ceil(base64.length / 4) * 4, '=')), (char) =>
    char.charCodeAt(0),
  );
}

/** Whether the subscription was made with this VAPID public key (base64url, as the API sends it). */
export function madeWithKey(subscription: PushSubscription, publicKey: string): boolean {
  const own = subscription.options?.applicationServerKey;
  if (!own) return true; // The browser does not say: assume it is current.
  const expected = base64UrlBytes(publicKey);
  const actual = new Uint8Array(own);
  return actual.length === expected.length && actual.every((byte, i) => byte === expected[i]);
}

/**
 * This device's notifications (`SwPush`): the permission, the subscription and its row in the
 * API, plus what the service worker reports while the app is open.
 *
 * Every start registers the subscription again (it is an upsert): the push service may have
 * rotated it, or the device may now belong to whoever signed in last. A subscription made with
 * an old VAPID key (the server's pair was rotated) is replaced by one with the current key,
 * without asking again: the permission stays granted.
 */
@Injectable({ providedIn: 'root' })
export class PushNotifications {
  private readonly swPush = inject(SwPush);
  private readonly api = inject(Api);
  private readonly session = inject(Session);
  private readonly subscription = toSignal(this.swPush.subscription, { initialValue: null });
  private registered: string | null = null;
  private inflight: { endpoint: string; done: Promise<void> } | null = null;
  private serverKey: Promise<string> | null = null;

  /** The service worker runs: production build over HTTPS (or localhost). */
  readonly supported = this.swPush.isEnabled;
  readonly permission = signal<PermissionState>(currentPermission());
  /** Notifications reach this device. */
  readonly active = computed(() => this.permission() === 'granted' && this.subscription() !== null);
  /** This device's id in the API's list (`GET /api/notifications/subscriptions`). */
  readonly deviceId = signal<string | null>(null);
  /** The last dose notification shown while the app was open, for the in-app alert. */
  readonly incoming = signal<IncomingNotice | null>(null);
  /**
   * Grows each time doses may have changed outside the app: a push arrived or a notification
   * button was used. «Hoy» refetches on it.
   */
  readonly outsideChanges = signal(0);

  constructor() {
    effect(() => {
      const subscription = this.subscription();
      if (!this.session.signedIn() || !subscription) {
        this.registered = null;
        return;
      }
      untracked(() => void this.register(subscription).catch(() => undefined));
    });
    this.swPush.messages.subscribe((message) => {
      this.outsideChanges.update((count) => count + 1);
      const notice = (message as Partial<PushPayload>).notification;
      if (notice?.data.doseId) this.incoming.set(notice);
    });
    this.swPush.notificationClicks.subscribe(() => {
      this.outsideChanges.update((count) => count + 1);
    });
  }

  /** Asks for permission, subscribes this browser and registers it with the API. */
  async enable(): Promise<void> {
    if (!this.supported) {
      throw new Error('Instala la app o ábrela desde su dirección segura para activar avisos.');
    }
    const serverPublicKey = await this.publicKey();
    try {
      // The browser refuses a second subscription with a different key.
      const current = this.subscription();
      if (current && !madeWithKey(current, serverPublicKey)) await this.dropOutdated(current);
      const subscription = await this.swPush.requestSubscription({ serverPublicKey });
      await this.register(subscription);
    } finally {
      this.permission.set(currentPermission());
    }
  }

  /** Turns notifications off on this device (also on sign-out). Never fails on the network. */
  async disable(): Promise<void> {
    const subscription = this.subscription();
    if (!subscription) return;
    await this.api.unsubscribe(subscription.endpoint).catch(() => undefined);
    await this.swPush.unsubscribe().catch(() => undefined);
    this.registered = null;
    this.deviceId.set(null);
  }

  /** After the account is deleted (its rows went with it): only this browser's subscription. */
  async forget(): Promise<void> {
    await this.swPush.unsubscribe().catch(() => undefined);
    this.registered = null;
    this.deviceId.set(null);
  }

  sendTest(): Promise<number> {
    return this.api.sendTestNotification();
  }

  dismissIncoming(): void {
    this.incoming.set(null);
  }

  /** Once a dose is dealt with in the app, its notification in the tray is stale: close it. */
  async closeShown(doseId: string): Promise<void> {
    try {
      const registration = await globalThis.navigator?.serviceWorker?.getRegistration();
      const shown = (await registration?.getNotifications({ tag: `dose-${doseId}` })) ?? [];
      for (const notification of shown) notification.close();
    } catch {
      // Not supported here: the tray keeps it, which is harmless.
    }
  }

  /** Registers the subscription with the API; calls for the same one share the request. */
  private register(subscription: PushSubscription): Promise<void> {
    if (this.registered === subscription.endpoint) return Promise.resolve();
    if (this.inflight?.endpoint === subscription.endpoint) return this.inflight.done;
    const done = this.registerNow(subscription).finally(() => {
      if (this.inflight?.done === done) this.inflight = null;
    });
    this.inflight = { endpoint: subscription.endpoint, done };
    return done;
  }

  private async registerNow(subscription: PushSubscription): Promise<void> {
    const publicKey = await this.publicKey().catch(() => null);
    if (publicKey && !madeWithKey(subscription, publicKey)) {
      await this.dropOutdated(subscription);
      if (currentPermission() === 'granted') {
        // The new subscription comes back through `swPush.subscription`, which registers it.
        await this.swPush.requestSubscription({ serverPublicKey: publicKey });
      }
      return;
    }
    const { id } = await this.api.subscribe(subscription.toJSON() as PushSubscriptionRequest);
    this.registered = subscription.endpoint;
    this.deviceId.set(id);
  }

  /** The API's VAPID public key, asked once per start. */
  private publicKey(): Promise<string> {
    this.serverKey ??= this.api.vapidPublicKey().catch((error: unknown) => {
      this.serverKey = null;
      throw error;
    });
    return this.serverKey;
  }

  /** Removes a subscription made with an old VAPID key, here and in the API. */
  private async dropOutdated(subscription: PushSubscription): Promise<void> {
    await this.api.unsubscribe(subscription.endpoint).catch(() => undefined);
    await this.swPush.unsubscribe();
    this.deviceId.set(null);
  }
}
