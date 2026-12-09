import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestApp } from './support/app.js';

describe('auth attempt limits', () => {
  let app: NestExpressApplication;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp({ env: { AUTH_ATTEMPTS_PER_MINUTE: '2' } });
  });
  afterAll(() => app.close());

  it('limits login attempts per IP and email', async () => {
    const attempt = (email: string) =>
      http().post('/api/auth/login').send({ email, password: 'whatever' });
    expect((await attempt('ana@example.com')).status).toBe(401);
    expect((await attempt('ANA@example.com')).status).toBe(401);
    const blocked = await attempt('ana@example.com');
    expect(blocked.status).toBe(429);
    expect(blocked.body).toMatchObject({ code: 'TOO_MANY_REQUESTS' });
    // Someone else behind the same IP can still sign in.
    expect((await attempt('bea@example.com')).status).toBe(401);
  });

  it('limits registrations per IP', async () => {
    const register = (n: number) =>
      http()
        .post('/api/auth/register')
        .send({ email: `user${n}@example.com`, name: 'U', password: 'long enough' });
    expect((await register(1)).status).toBe(201);
    expect((await register(2)).status).toBe(201);
    expect((await register(3)).status).toBe(429);
  });
});
