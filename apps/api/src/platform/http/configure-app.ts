import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import type { AppConfig } from '../config/config.module.js';
import { ProblemDetailsFilter } from './problem-details.filter.js';

/**
 * HTTP-level setup shared by `main.ts` and the e2e tests, so tests exercise the same routing
 * and middleware as production.
 *
 * No CORS: the PWA and the API share an origin (Angular's dev proxy in development, nginx in
 * production), so the browser's same-origin policy is the whole policy.
 */
export function configureApp(app: NestExpressApplication): NestExpressApplication {
  app.disable('x-powered-by');
  // Behind two nginx (the VPS's and the web container's) every request comes from a proxy;
  // trusting them gives rate limits the client's IP (PLAN.md, Hito 1).
  const proxies = app.get<AppConfig>(ConfigService).get('TRUST_PROXY', { infer: true });
  if (proxies.length > 0) app.set('trust proxy', proxies);
  app.use(helmet());
  app.use(cookieParser());
  app.useBodyParser('json', { limit: '100kb' });
  app.setGlobalPrefix('api');
  app.useGlobalFilters(new ProblemDetailsFilter());
  app.enableShutdownHooks();
  return app;
}
