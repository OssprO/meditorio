import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module.js';
import { UsersModule } from '../users/users.module.js';
import { DoseActions } from './application/dose-actions.js';
import { DoseMaintenance } from './application/dose-maintenance.js';
import { DoseScheduler } from './application/dose-scheduler.js';
import { TodayDoses } from './application/today-doses.js';
import { ACTION_TOKENS } from './domain/action-tokens.js';
import { DOSE_REPOSITORY } from './domain/dose.js';
import { DOSE_DISPATCH_REPOSITORY } from './domain/notices.js';
import { DosesController } from './http/doses.controller.js';
import { JoseActionTokens } from './infrastructure/jose-action-tokens.js';
import { PrismaDoseDispatchRepository } from './infrastructure/prisma-dose-dispatch.repository.js';
import { PrismaDoseRepository } from './infrastructure/prisma-dose.repository.js';
import { DoseJobs } from './jobs/dose.jobs.js';

@Module({
  imports: [UsersModule, NotificationsModule],
  controllers: [DosesController],
  providers: [
    DoseActions,
    TodayDoses,
    DoseScheduler,
    DoseMaintenance,
    DoseJobs,
    { provide: DOSE_REPOSITORY, useClass: PrismaDoseRepository },
    { provide: DOSE_DISPATCH_REPOSITORY, useClass: PrismaDoseDispatchRepository },
    { provide: ACTION_TOKENS, useClass: JoseActionTokens },
  ],
  exports: [DoseScheduler, DoseMaintenance],
})
export class DosesModule {}
