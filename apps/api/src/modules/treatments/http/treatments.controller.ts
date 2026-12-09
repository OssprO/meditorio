import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import {
  createTreatmentRequestSchema,
  listTreatmentsQuerySchema,
  type TreatmentDto,
  type TreatmentSummaryDto,
  updateTreatmentRequestSchema,
} from '@meditorio/contracts';
import { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../../platform/http/auth.js';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe.js';
import { Treatments } from '../application/treatments.js';
import { toTreatmentDto, toTreatmentInput, toTreatmentSummaryDto } from './treatment.presenter.js';

const idPipe = new ZodValidationPipe(z.uuid());

@Controller('treatments')
export class TreatmentsController {
  constructor(@Inject(Treatments) private readonly treatments: Treatments) {}

  /** Creates the treatment and every dose of its medications. */
  @Post()
  async create(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(createTreatmentRequestSchema))
    body: z.output<typeof createTreatmentRequestSchema>,
  ): Promise<TreatmentDto> {
    return toTreatmentDto(await this.treatments.create(user.id, toTreatmentInput(body)));
  }

  /** Newest first. */
  @Get()
  async list(
    @CurrentUser() user: AuthUser,
    @Query(new ZodValidationPipe(listTreatmentsQuerySchema))
    query: z.output<typeof listTreatmentsQuerySchema>,
  ): Promise<TreatmentSummaryDto[]> {
    return (await this.treatments.list(user.id, query.status)).map(toTreatmentSummaryDto);
  }

  /** With its medications and progress. */
  @Get(':id')
  async get(@CurrentUser() user: AuthUser, @Param('id', idPipe) id: string): Promise<TreatmentDto> {
    return toTreatmentDto(await this.treatments.get(user.id, id));
  }

  @Patch(':id')
  async update(
    @CurrentUser() user: AuthUser,
    @Param('id', idPipe) id: string,
    @Body(new ZodValidationPipe(updateTreatmentRequestSchema))
    body: z.output<typeof updateTreatmentRequestSchema>,
  ): Promise<TreatmentDto> {
    return toTreatmentDto(await this.treatments.edit(user.id, id, toTreatmentInput(body)));
  }

  /** Skips every dose still open. */
  @Patch(':id/cancel')
  @HttpCode(200)
  async cancel(
    @CurrentUser() user: AuthUser,
    @Param('id', idPipe) id: string,
  ): Promise<TreatmentDto> {
    return toTreatmentDto(await this.treatments.cancel(user.id, id));
  }

  /** With its medications and doses, in any status. */
  @Delete(':id')
  @HttpCode(204)
  async delete(@CurrentUser() user: AuthUser, @Param('id', idPipe) id: string): Promise<void> {
    await this.treatments.delete(user.id, id);
  }
}
