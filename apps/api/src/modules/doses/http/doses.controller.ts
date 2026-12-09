import { Controller, Get, HttpCode, Inject, Param, Post, Query } from '@nestjs/common';
import {
  type DoseAction,
  doseActionSchema,
  type DoseDto,
  NOTIFICATION_ACTIONS,
  signedDoseActionQuerySchema,
  type TodayDosesResponse,
} from '@meditorio/contracts';
import { z } from 'zod';
import { type AuthUser, CurrentUser, Public } from '../../../platform/http/auth.js';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe.js';
import { DoseActions } from '../application/dose-actions.js';
import { TodayDoses } from '../application/today-doses.js';
import { toDoseDto, toTodayResponse } from './dose.presenter.js';

const idPipe = new ZodValidationPipe(z.uuid());
const notificationActionPipe = new ZodValidationPipe(
  doseActionSchema.refine((action) => NOTIFICATION_ACTIONS.includes(action)),
);

@Controller('doses')
export class DosesController {
  constructor(
    @Inject(TodayDoses) private readonly today: TodayDoses,
    @Inject(DoseActions) private readonly actions: DoseActions,
  ) {}

  @Get('today')
  async getToday(@CurrentUser() user: AuthUser): Promise<TodayDosesResponse> {
    return toTodayResponse(await this.today.get(user.id));
  }

  @Post(':id/take')
  @HttpCode(200)
  take(@CurrentUser() user: AuthUser, @Param('id', idPipe) id: string): Promise<DoseDto> {
    return this.act(user, id, 'take');
  }

  /** Due again in 10 minutes; the doses after it keep their times. */
  @Post(':id/snooze')
  @HttpCode(200)
  snooze(@CurrentUser() user: AuthUser, @Param('id', idPipe) id: string): Promise<DoseDto> {
    return this.act(user, id, 'snooze');
  }

  @Post(':id/skip')
  @HttpCode(200)
  skip(@CurrentUser() user: AuthUser, @Param('id', idPipe) id: string): Promise<DoseDto> {
    return this.act(user, id, 'skip');
  }

  /**
   * A notification button (PLAN.md §2.1). Angular's service worker requests it with a plain
   * GET and no session: the signed `t` authorizes it. The logs never record query strings.
   */
  @Public()
  @Get(':id/actions/:action')
  @HttpCode(204)
  async actFromNotification(
    @Param('id', idPipe) id: string,
    @Param('action', notificationActionPipe) action: DoseAction,
    @Query(new ZodValidationPipe(signedDoseActionQuerySchema))
    query: z.output<typeof signedDoseActionQuerySchema>,
  ): Promise<void> {
    await this.actions.actBySignedLink(id, action, query.t);
  }

  private async act(user: AuthUser, id: string, action: DoseAction): Promise<DoseDto> {
    return toDoseDto(await this.actions.act(user.id, id, action));
  }
}
