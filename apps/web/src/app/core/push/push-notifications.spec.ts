import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SwPush } from '@angular/service-worker';
import { BehaviorSubject, Subject } from 'rxjs';
import { signedIn } from '../../../testing/session';
import { madeWithKey, PushNotifications } from './push-notifications';

const settle = () => new Promise((resolve) => setTimeout(resolve));

const OLD_KEY = 'AQID'; // bytes 1, 2, 3
const NEW_KEY = 'BAUG'; // bytes 4, 5, 6

function bytes(key: string): ArrayBuffer {
  return Uint8Array.from(atob(key), (char) => char.charCodeAt(0)).buffer;
}

function subscription(endpoint: string, key: string): PushSubscription {
  return {
    endpoint,
    options: { applicationServerKey: bytes(key), userVisibleOnly: true },
    toJSON: () => ({ endpoint, keys: { p256dh: 'p', auth: 'a' } }),
  } as unknown as PushSubscription;
}

class FakeSwPush {
  readonly isEnabled = true;
  readonly subscription = new BehaviorSubject<PushSubscription | null>(null);
  readonly messages = new Subject<object>();
  readonly notificationClicks = new Subject<object>();
  readonly requestSubscription = vi.fn(({ serverPublicKey }: { serverPublicKey: string }) => {
    const fresh = subscription(`https://push.example/${serverPublicKey}`, serverPublicKey);
    this.subscription.next(fresh);
    return Promise.resolve(fresh);
  });
  readonly unsubscribe = vi.fn(() => {
    this.subscription.next(null);
    return Promise.resolve();
  });
}

describe('madeWithKey', () => {
  it('compares the subscription key with the base64url public key', () => {
    expect(madeWithKey(subscription('e', OLD_KEY), OLD_KEY)).toBe(true);
    expect(madeWithKey(subscription('e', OLD_KEY), NEW_KEY)).toBe(false);
  });

  it('trusts a subscription that does not say its key', () => {
    const unknown = { endpoint: 'e', options: { applicationServerKey: null } };
    expect(madeWithKey(unknown as unknown as PushSubscription, NEW_KEY)).toBe(true);
  });
});

describe('PushNotifications', () => {
  let http: HttpTestingController;
  let swPush: FakeSwPush;

  beforeEach(async () => {
    vi.stubGlobal('Notification', { permission: 'granted' });
    swPush = new FakeSwPush();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: SwPush, useValue: swPush },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    await signedIn();
  });
  afterEach(() => {
    http.verify();
    vi.unstubAllGlobals();
  });

  function answerKey(key: string): void {
    http.expectOne('/api/notifications/vapid-public-key').flush({ publicKey: key });
  }

  it('registers a subscription made with the current key once', async () => {
    const push = TestBed.inject(PushNotifications);
    swPush.subscription.next(subscription('https://push.example/phone', NEW_KEY));
    TestBed.tick();
    await settle();
    answerKey(NEW_KEY);
    await settle();
    const registering = http.expectOne('/api/notifications/subscriptions');
    expect(registering.request.body).toMatchObject({ endpoint: 'https://push.example/phone' });
    registering.flush({ id: 'd1' });
    await settle();

    expect(push.deviceId()).toBe('d1');
    expect(swPush.requestSubscription).not.toHaveBeenCalled();
  });

  it('replaces a subscription made with a rotated key, without asking again', async () => {
    const push = TestBed.inject(PushNotifications);
    swPush.subscription.next(subscription('https://push.example/old', OLD_KEY));
    TestBed.tick();
    await settle();
    answerKey(NEW_KEY);
    await settle();

    const dropping = http.expectOne(
      (req) => req.method === 'DELETE' && req.url === '/api/notifications/subscriptions',
    );
    expect(dropping.request.body).toEqual({ endpoint: 'https://push.example/old' });
    dropping.flush(null);
    await settle();
    expect(swPush.unsubscribe).toHaveBeenCalled();
    expect(swPush.requestSubscription).toHaveBeenCalledWith({ serverPublicKey: NEW_KEY });

    TestBed.tick();
    await settle();
    const registering = http.expectOne(
      (req) => req.method === 'POST' && req.url === '/api/notifications/subscriptions',
    );
    expect(registering.request.body).toMatchObject({ endpoint: `https://push.example/${NEW_KEY}` });
    registering.flush({ id: 'd2' });
    await settle();
    expect(push.deviceId()).toBe('d2');
  });

  it('turning notifications on first drops a subscription with a rotated key', async () => {
    const push = TestBed.inject(PushNotifications);
    vi.stubGlobal('Notification', { permission: 'default' });
    swPush.subscription.next(subscription('https://push.example/old', OLD_KEY));
    TestBed.tick();
    await settle();
    answerKey(NEW_KEY);
    await settle();
    http
      .expectOne((req) => req.method === 'DELETE' && req.url === '/api/notifications/subscriptions')
      .flush(null);
    await settle();
    // Without the permission it does not subscribe again on its own.
    expect(swPush.requestSubscription).not.toHaveBeenCalled();

    vi.stubGlobal('Notification', { permission: 'granted' });
    const enabling = push.enable();
    await settle();
    TestBed.tick();
    await settle();
    http
      .expectOne((req) => req.method === 'POST' && req.url === '/api/notifications/subscriptions')
      .flush({ id: 'd3' });
    await enabling;
    expect(swPush.requestSubscription).toHaveBeenCalledOnce();
    expect(push.active()).toBe(true);
  });
});
