import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp, signUp } from './support/app.js';

describe('a server without VAPID keys', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });
  afterAll(() => app.close());

  it('boots, and says push is not configured', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/notifications/vapid-public-key')
      .expect(503);
    expect(response.body).toMatchObject({ code: 'PUSH_NOT_CONFIGURED' });

    const { auth } = await signUp(app, 'off@example.com');
    await request(app.getHttpServer()).post('/api/notifications/test').set(auth).expect(503);
  });
});
