import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { HealthResponse } from '@meditorio/contracts';
import type { AppConfig } from '../config/config.module.js';
import { Public } from '../http/auth.js';
import { PrismaService } from '../prisma/prisma.service.js';

/** How long the database has to answer before the API counts it as down. */
export const READY_TIMEOUT_MS = 3000;

/**
 * `GET /api/health` says the process is up (Docker's healthcheck: restarting the API does
 * not fix a database that is down). `GET /api/health/ready` also asks the database, for an
 * external monitor: it answers 503 when the app cannot serve anything useful. Both are public:
 * Docker, deploy.sh and the PWA call them without signing in.
 */
@Public()
@Controller('health')
export class HealthController {
  constructor(
    @Inject(ConfigService) private readonly config: AppConfig,
    @Inject(PrismaService) private readonly prisma: PrismaService,
  ) {}

  @Get()
  check(): HealthResponse {
    return {
      status: 'ok',
      version: this.config.get('APP_VERSION', { infer: true }),
      uptimeSeconds: Math.floor(process.uptime()),
      timestamp: new Date().toISOString(),
    };
  }

  @Get('ready')
  async ready(): Promise<HealthResponse> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('timed out')), READY_TIMEOUT_MS);
    });
    try {
      await Promise.race([this.prisma.$queryRaw`SELECT 1`, timeout]);
    } catch {
      throw new ServiceUnavailableException('The database does not answer');
    } finally {
      clearTimeout(timer);
    }
    return this.check();
  }
}
