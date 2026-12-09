import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ThrottlerModule } from '@nestjs/throttler';
import type { AppConfig } from '../config/config.module.js';

/**
 * Request limits, per minute. Only routes that opt in with a guard are limited: register and
 * login, AUTH_ATTEMPTS_PER_MINUTE each. ThrottlerModule is global. The count lives in memory,
 * which is right for the single API instance Meditorio runs.
 */
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: AppConfig) => [
        { ttl: 60_000, limit: config.get('AUTH_ATTEMPTS_PER_MINUTE', { infer: true }) },
      ],
    }),
  ],
})
export class ThrottlingModule {}
