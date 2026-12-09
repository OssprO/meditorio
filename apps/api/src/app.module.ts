import { Module } from '@nestjs/common';
import { ConditionalModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { AuthModule } from './modules/auth/auth.module.js';
import { DosesModule } from './modules/doses/doses.module.js';
import { NotificationsModule } from './modules/notifications/notifications.module.js';
import { TreatmentsModule } from './modules/treatments/treatments.module.js';
import { UsersModule } from './modules/users/users.module.js';
import { ClockModule } from './platform/clock/clock.js';
import { ConfigModule } from './platform/config/config.module.js';
import { validateEnv } from './platform/config/env.js';
import { HealthModule } from './platform/health/health.module.js';
import { LoggerModule } from './platform/logger/logger.module.js';
import { PrismaModule } from './platform/prisma/prisma.module.js';
import { ThrottlingModule } from './platform/throttling/throttling.module.js';

@Module({
  imports: [
    ConfigModule,
    LoggerModule,
    PrismaModule,
    ClockModule,
    ThrottlingModule,
    HealthModule,
    UsersModule,
    AuthModule,
    TreatmentsModule,
    NotificationsModule,
    DosesModule,
    // The @Cron timers (dose notifications, maintenance) only run with JOBS_ENABLED.
    ConditionalModule.registerWhen(
      ScheduleModule.forRoot(),
      (env) => validateEnv(env).JOBS_ENABLED,
    ),
  ],
})
export class AppModule {}
