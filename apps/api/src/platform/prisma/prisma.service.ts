import { Inject, Injectable, type OnApplicationShutdown } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';
import type { AppConfig } from '../config/config.module.js';
import { PrismaClient } from './generated/client.js';

/**
 * The database client every repository shares. It connects lazily on the first query, so
 * the API boots (and answers /api/health) even before the database is up.
 */
@Injectable()
export class PrismaService extends PrismaClient implements OnApplicationShutdown {
  constructor(@Inject(ConfigService) config: AppConfig) {
    super({
      adapter: new PrismaPg({ connectionString: config.get('DATABASE_URL', { infer: true }) }),
    });
  }

  onApplicationShutdown(): Promise<void> {
    return this.$disconnect();
  }
}
