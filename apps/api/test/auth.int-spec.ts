import type { AuthResponse, ProblemDetails } from '@meditorio/contracts';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PrismaService } from '../src/platform/prisma/prisma.service.js';
import { FakeClock } from '../src/testing/fakes.js';
import { createTestApp, refreshCookieOf } from './support/app.js';

const ana = {
  email: ' Ana@Example.com ',
  name: 'Ana',
  password: 'correct horse',
  timezone: 'america/mexico_city',
};

describe('auth over HTTP', () => {
  const clock = new FakeClock();
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp({ clock });
    prisma = app.get(PrismaService);
  });
  afterAll(() => app.close());
  beforeEach(() => prisma.$executeRaw`TRUNCATE app_user CASCADE`);

  async function registered() {
    const response = await http().post('/api/auth/register').send(ana).expect(201);
    const body = response.body as AuthResponse;
    return { ...body, cookie: refreshCookieOf(response.headers['set-cookie'])! };
  }

  it('keeps health public', async () => {
    await http().get('/api/health').expect(200);
    await http().get('/api/health/ready').expect(200);
  });

  it('requires an access token everywhere else', async () => {
    const response = await http().get('/api/auth/me').expect(401);
    expect(response.headers['content-type']).toContain('application/problem+json');
    expect(response.body).toMatchObject({ status: 401, code: 'UNAUTHENTICATED' });
    await http().get('/api/auth/me').set('Authorization', 'Bearer forged').expect(401);
  });

  it('registers, signs in and sets the refresh cookie safely', async () => {
    const response = await http().post('/api/auth/register').send(ana).expect(201);
    const body = response.body as AuthResponse;
    expect(body.accessToken).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(body).toMatchObject({
      accessTokenExpiresAt: new Date(clock.now().getTime() + 15 * 60_000).toISOString(),
      user: { email: 'ana@example.com', name: 'Ana', timezone: 'America/Mexico_City' },
    });
    expect(body.user).not.toHaveProperty('passwordHash');

    const setCookie = (response.headers['set-cookie'] as unknown as string[]).join('; ');
    expect(setCookie).toMatch(/meditorio_refresh=[\w-]{43};/);
    expect(setCookie).toContain('Path=/api/auth');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('Secure');
    expect(setCookie).toContain('SameSite=Strict');

    const stored = await prisma.user.findUniqueOrThrow({ where: { email: 'ana@example.com' } });
    expect(stored.passwordHash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
  });

  it('rejects a second account with the same email and an invalid request', async () => {
    await registered();
    const taken = await http()
      .post('/api/auth/register')
      .send({ ...ana, email: 'ANA@example.com' })
      .expect(409);
    expect(taken.body).toMatchObject({ code: 'EMAIL_TAKEN' });

    const invalid = await http()
      .post('/api/auth/register')
      .send({ email: 'nope', name: '', password: 'short' })
      .expect(400);
    expect(invalid.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect((invalid.body as ProblemDetails).errors?.map((e) => e.path)).toEqual([
      'email',
      'name',
      'password',
    ]);
  });

  it('logs in with the right password only', async () => {
    await registered();
    const wrong = await http()
      .post('/api/auth/login')
      .send({ email: ana.email, password: 'wrong password' })
      .expect(401);
    expect(wrong.body).toMatchObject({ code: 'INVALID_CREDENTIALS' });

    const ok = await http()
      .post('/api/auth/login')
      .send({ email: 'ana@example.com', password: ana.password })
      .expect(200);
    expect(refreshCookieOf(ok.headers['set-cookie'])).toBeDefined();
    const { accessToken, user } = ok.body as AuthResponse;
    await http().get('/api/auth/me').set('Authorization', `Bearer ${accessToken}`).expect(200, {
      id: user.id,
      email: 'ana@example.com',
      name: 'Ana',
      timezone: 'America/Mexico_City',
      createdAt: user.createdAt,
    });
  });

  it('expires access tokens after 15 minutes', async () => {
    const { accessToken } = await registered();
    clock.advance(15 * 60_000);
    await http().get('/api/auth/me').set('Authorization', `Bearer ${accessToken}`).expect(401);
  });

  it('rotates the refresh token and revokes the session when an old one comes back', async () => {
    const { cookie: first } = await registered();
    const rotated = await http().post('/api/auth/refresh').set('Cookie', first).expect(200);
    const second = refreshCookieOf(rotated.headers['set-cookie'])!;
    expect(second).not.toBe(first);

    clock.advance(31_000); // past the grace period: this is a stolen copy
    const reused = await http().post('/api/auth/refresh').set('Cookie', first).expect(401);
    expect(reused.body).toMatchObject({ code: 'REFRESH_TOKEN_REUSED' });
    expect(String(reused.headers['set-cookie'])).toContain('meditorio_refresh=;');
    await http().post('/api/auth/refresh').set('Cookie', second).expect(401);
  });

  it('lets two simultaneous refreshes with one token both succeed, leaving one session token', async () => {
    const { cookie, user } = await registered();
    const [a, b] = await Promise.all([
      http().post('/api/auth/refresh').set('Cookie', cookie),
      http().post('/api/auth/refresh').set('Cookie', cookie),
    ]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const active = await prisma.refreshToken.count({
      where: { userId: user.id, rotatedAt: null, revokedAt: null },
    });
    expect(active).toBe(1);
  });

  it('answers a refresh without a cookie with 401', async () => {
    const response = await http().post('/api/auth/refresh').expect(401);
    expect(response.body).toMatchObject({ code: 'SESSION_INVALID' });
  });

  it('logs out: the cookie is cleared and its session ends', async () => {
    const { cookie } = await registered();
    const response = await http().post('/api/auth/logout').set('Cookie', cookie).expect(204);
    expect(String(response.headers['set-cookie'])).toContain('meditorio_refresh=;');
    await http().post('/api/auth/refresh').set('Cookie', cookie).expect(401);
    await http().post('/api/auth/logout').expect(204);
  });

  it('updates the name and time zone of the signed-in user', async () => {
    const { accessToken } = await registered();
    const auth = { Authorization: `Bearer ${accessToken}` };
    await http()
      .patch('/api/users/me')
      .set(auth)
      .send({ timezone: 'europe/madrid' })
      .expect(200)
      .expect((r) => expect(r.body).toMatchObject({ name: 'Ana', timezone: 'Europe/Madrid' }));
    await http().patch('/api/users/me').set(auth).send({ timezone: 'Mars/Base' }).expect(400);
    await http().patch('/api/users/me').set(auth).send({}).expect(400);
    await http().patch('/api/users/me').send({ name: 'Bea' }).expect(401);
  });

  it('deletes the account and everything in it, only with the password', async () => {
    const { accessToken, cookie, user } = await registered();
    const auth = { Authorization: `Bearer ${accessToken}` };
    await http()
      .post('/api/treatments')
      .set(auth)
      .send({
        diagnosisName: 'Gripe',
        startAt: '2026-12-08T08:00:00Z',
        medications: [
          {
            name: 'Paracetamol',
            dosage: '1 tableta',
            scheduleMode: 'INTERVAL',
            firstDoseAt: '2026-12-08T08:00:00Z',
            intervalHours: 8,
            durationDays: 2,
          },
        ],
      })
      .expect(201);
    await prisma.pushSubscription.create({
      data: { userId: user.id, endpoint: 'https://push.example/1', p256dh: 'p', auth: 'a' },
    });

    const wrong = await http()
      .delete('/api/users/me')
      .set(auth)
      .send({ password: 'wrong horse' })
      .expect(403);
    expect(wrong.body).toMatchObject({ code: 'WRONG_PASSWORD' });
    await http().delete('/api/users/me').set(auth).send({}).expect(400);
    expect(await prisma.user.count()).toBe(1);

    const deleted = await http()
      .delete('/api/users/me')
      .set(auth)
      .send({ password: ana.password })
      .expect(204);
    expect(String(deleted.headers['set-cookie'])).toContain('meditorio_refresh=;');

    const left = await Promise.all([
      prisma.user.count(),
      prisma.refreshToken.count(),
      prisma.pushSubscription.count(),
      prisma.treatment.count(),
      prisma.medication.count(),
      prisma.doseEvent.count(),
    ]);
    expect(left).toEqual([0, 0, 0, 0, 0, 0]);
    await http().post('/api/auth/refresh').set('Cookie', cookie).expect(401);
    await http().get('/api/auth/me').set(auth).expect(401);
  });
});
