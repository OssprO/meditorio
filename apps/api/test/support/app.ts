import { ConsoleLogger } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { AuthResponse } from '@meditorio/contracts';
import request from 'supertest';
import { inject } from 'vitest';
import type { Clock } from '../../src/platform/clock/clock.js';

/**
 * The whole API, as main.ts builds it, against the Testcontainers database. The environment is
 * set before AppModule is imported: ConfigModule validates it when that import runs, once per
 * test file.
 */
export async function createTestApp(
  options: { env?: Record<string, string>; clock?: Clock } = {},
): Promise<NestExpressApplication> {
  Object.assign(process.env, {
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: inject('databaseUrl'),
    JWT_SECRET: 'integration-tests-secret-at-least-32-characters',
    ACTION_TOKEN_SECRET: 'integration-tests-action-secret-of-32-chars',
    JOBS_ENABLED: 'false',
    AUTH_ATTEMPTS_PER_MINUTE: '1000',
    // process.env outlives each test file: start without push unless the file asks for it.
    VAPID_PUBLIC_KEY: '',
    VAPID_PRIVATE_KEY: '',
    ...options.env,
  });
  const [{ AppModule }, { configureApp }, { CLOCK }] = await Promise.all([
    import('../../src/app.module.js'),
    import('../../src/platform/http/configure-app.js'),
    import('../../src/platform/clock/clock.js'),
  ]);
  // Only errors: the framework's debug lines would bury the test output.
  let builder = Test.createTestingModule({ imports: [AppModule] }).setLogger(
    new ConsoleLogger({ logLevels: ['error'] }),
  );
  if (options.clock) builder = builder.overrideProvider(CLOCK).useValue(options.clock);
  const app = (await builder.compile()).createNestApplication<NestExpressApplication>();
  configureApp(app);
  await app.init();
  return app;
}

/** The refresh cookie a response set: `meditorio_refresh=…`, ready for a Cookie header. */
export function refreshCookieOf(setCookie: string[] | string | undefined): string | undefined {
  const cookies = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  return cookies.find((c) => c.startsWith('meditorio_refresh='))?.split(';')[0];
}

/** Registers someone (in Mexico City unless told otherwise) and returns their bearer header. */
export async function signUp(
  app: NestExpressApplication,
  email: string,
  timezone = 'America/Mexico_City',
): Promise<{ userId: string; auth: { Authorization: string } }> {
  const response = await request(app.getHttpServer())
    .post('/api/auth/register')
    .send({ email, name: email.split('@')[0], password: 'correct horse', timezone })
    .expect(201);
  const body = response.body as AuthResponse;
  return { userId: body.user.id, auth: { Authorization: `Bearer ${body.accessToken}` } };
}

/** Signs in again (the access token lasts 15 minutes of the test clock). */
export async function signIn(
  app: NestExpressApplication,
  email: string,
): Promise<{ Authorization: string }> {
  const response = await request(app.getHttpServer())
    .post('/api/auth/login')
    .send({ email, password: 'correct horse' })
    .expect(200);
  return { Authorization: `Bearer ${(response.body as AuthResponse).accessToken}` };
}
