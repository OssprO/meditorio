import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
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
    JOBS_ENABLED: 'false',
    AUTH_ATTEMPTS_PER_MINUTE: '1000',
    ...options.env,
  });
  const [{ AppModule }, { configureApp }, { CLOCK }] = await Promise.all([
    import('../../src/app.module.js'),
    import('../../src/platform/http/configure-app.js'),
    import('../../src/platform/clock/clock.js'),
  ]);
  let builder = Test.createTestingModule({ imports: [AppModule] });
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
