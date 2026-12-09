import {
  Body,
  Controller,
  Delete,
  HttpCode,
  HttpStatus,
  Inject,
  Res,
  UseGuards,
} from '@nestjs/common';
import { deleteAccountRequestSchema } from '@meditorio/contracts';
import type { Response } from 'express';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../../platform/http/auth.js';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe.js';
import { DeleteAccount } from '../application/delete-account.js';
import { LoginThrottlerGuard } from './login-throttler.guard.js';
import { clearRefreshCookie } from './refresh-cookie.js';

/** The account itself. Here and not in UsersController because it needs the password hasher. */
@Controller('users')
export class AccountController {
  constructor(@Inject(DeleteAccount) private readonly deleteAccount: DeleteAccount) {}

  /** Erases the account and all its data. Limited like login: it checks a password. */
  @Delete('me')
  @UseGuards(LoginThrottlerGuard)
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteMe(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(deleteAccountRequestSchema))
    body: z.output<typeof deleteAccountRequestSchema>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.deleteAccount.execute(user.id, body.password);
    clearRefreshCookie(response);
  }
}
