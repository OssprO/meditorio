import { Module } from '@nestjs/common';
import { UsersModule } from '../users/users.module.js';
import { ScheduleGenerator } from './application/schedule-generator.js';
import { Treatments } from './application/treatments.js';
import { TREATMENT_REPOSITORY } from './domain/treatment.js';
import { TreatmentsController } from './http/treatments.controller.js';
import { PrismaTreatmentRepository } from './infrastructure/prisma-treatment.repository.js';

@Module({
  imports: [UsersModule],
  controllers: [TreatmentsController],
  providers: [
    Treatments,
    ScheduleGenerator,
    { provide: TREATMENT_REPOSITORY, useClass: PrismaTreatmentRepository },
  ],
})
export class TreatmentsModule {}
