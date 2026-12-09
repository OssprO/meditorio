import type {
  PushDeviceDto,
  PushSubscriptionResponse,
  TestNotificationResponse,
  VapidPublicKeyResponse,
} from '@meditorio/contracts';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { generateVAPIDKeys } from 'web-push';
import { PrismaService } from '../src/platform/prisma/prisma.service.js';
import { createTestApp, signUp } from './support/app.js';

const keys = generateVAPIDKeys();
const phone = {
  endpoint: 'https://fcm.googleapis.com/fcm/send/device-1',
  expirationTime: null,
  keys: { p256dh: 'BKey', auth: 'secret' },
};

describe('push subscriptions over HTTP', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp({
      env: { VAPID_PUBLIC_KEY: keys.publicKey, VAPID_PRIVATE_KEY: keys.privateKey },
    });
    prisma = app.get(PrismaService);
  });
  afterAll(() => app.close());
  beforeEach(() => prisma.$executeRaw`TRUNCATE app_user CASCADE`);

  it('gives anyone the VAPID public key', async () => {
    const response = await http().get('/api/notifications/vapid-public-key').expect(200);
    expect(response.body as VapidPublicKeyResponse).toEqual({ publicKey: keys.publicKey });
  });

  it('stores one row per device, moving it to whoever subscribed last', async () => {
    const ana = await signUp(app, 'ana@example.com');
    const bea = await signUp(app, 'bea@example.com');
    const subscribe = (auth: { Authorization: string }) =>
      http()
        .post('/api/notifications/subscriptions')
        .set(auth)
        .set('User-Agent', 'Chrome Android')
        .send(phone)
        .expect(200);

    const first = await subscribe(ana.auth);
    const again = await subscribe(ana.auth);
    expect((again.body as PushSubscriptionResponse).id).toBe(
      (first.body as PushSubscriptionResponse).id,
    );
    expect(await prisma.pushSubscription.findMany()).toMatchObject([
      { userId: ana.userId, endpoint: phone.endpoint, userAgent: 'Chrome Android' },
    ]);
    await subscribe(bea.auth);
    expect(await prisma.pushSubscription.findMany()).toMatchObject([{ userId: bea.userId }]);

    // Ana can no longer remove it; Bea can.
    const remove = (auth: { Authorization: string }) =>
      http()
        .delete('/api/notifications/subscriptions')
        .set(auth)
        .send({ endpoint: phone.endpoint })
        .expect(204);
    await remove(ana.auth);
    expect(await prisma.pushSubscription.count()).toBe(1);
    await remove(bea.auth);
    expect(await prisma.pushSubscription.count()).toBe(0);
  });

  it('lists the devices without their endpoints and removes one by id', async () => {
    const ana = await signUp(app, 'ana@example.com');
    const bea = await signUp(app, 'bea@example.com');
    const subscribed = await http()
      .post('/api/notifications/subscriptions')
      .set(ana.auth)
      .set('User-Agent', 'Chrome Android')
      .send(phone)
      .expect(200);
    const { id } = subscribed.body as PushSubscriptionResponse;

    const listed = await http().get('/api/notifications/subscriptions').set(ana.auth).expect(200);
    const devices = listed.body as PushDeviceDto[];
    expect(devices).toEqual([
      {
        id,
        userAgent: 'Chrome Android',
        createdAt: devices[0]?.createdAt,
        updatedAt: devices[0]?.updatedAt,
      },
    ]);
    expect(JSON.stringify(devices)).not.toContain(phone.endpoint);

    await http().delete(`/api/notifications/subscriptions/${id}`).set(bea.auth).expect(204);
    expect(await prisma.pushSubscription.count()).toBe(1);
    await http().delete('/api/notifications/subscriptions/not-a-uuid').set(ana.auth).expect(400);
    await http().delete(`/api/notifications/subscriptions/${id}`).set(ana.auth).expect(204);
    expect(await prisma.pushSubscription.count()).toBe(0);
  });

  it('only accepts https push endpoints with their keys', async () => {
    const { auth } = await signUp(app, 'ana@example.com');
    await http()
      .post('/api/notifications/subscriptions')
      .set(auth)
      .send({ ...phone, endpoint: 'http://push.example/x' })
      .expect(400);
    await http()
      .post('/api/notifications/subscriptions')
      .set(auth)
      .send({ endpoint: phone.endpoint })
      .expect(400);
    await http().post('/api/notifications/subscriptions').send(phone).expect(401);
  });

  it('sends a test to no device when there is none', async () => {
    const { auth } = await signUp(app, 'ana@example.com');
    const response = await http().post('/api/notifications/test').set(auth).expect(200);
    expect(response.body as TestNotificationResponse).toEqual({ sent: 0 });
  });
});
