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

/**
 * This device's notifications (`SwPush`): the permission, the subscription and its row in the
 * API, plus what the service worker reports while the app is open.
 *
 * Every start registers the subscription again (it is an upsert): the push service may have
 * rotated it, or the device may now belong to whoever signed in last.
 */
@Injectable({ providedIn: 'root' })
export class PushNotifications {
  private readonly swPush = inject(SwPush);
  private readonly api = inject(Api);
  private readonly session = inject(Session);
  private readonly subscription = toSignal(this.swPush.subscription, { initialValue: null });
  private registered: string | null = null;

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
    const serverPublicKey = await this.api.vapidPublicKey();
    try {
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

  private async register(subscription: PushSubscription): Promise<void> {
    if (this.registered === subscription.endpoint) return;
    const { id } = await this.api.subscribe(subscription.toJSON() as PushSubscriptionRequest);
    this.registered = subscription.endpoint;
    this.deviceId.set(id);
  }
}
