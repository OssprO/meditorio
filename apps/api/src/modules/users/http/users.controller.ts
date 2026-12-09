import { Body, Controller, Inject, Patch } from '@nestjs/common';
import { updateMeRequestSchema, type UserDto } from '@meditorio/contracts';
import type { z } from 'zod';
import { type AuthUser, CurrentUser } from '../../../platform/http/auth.js';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe.js';
import { Profiles } from '../application/profiles.js';
import { toUserDto } from './user.presenter.js';

@Controller('users')
export class UsersController {
  constructor(@Inject(Profiles) private readonly profiles: Profiles) {}

  /** Name and time zone. The email and password do not change in v1. */
  @Patch('me')
  async updateMe(
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(updateMeRequestSchema))
    changes: z.output<typeof updateMeRequestSchema>,
  ): Promise<UserDto> {
    return toUserDto(await this.profiles.update(user.id, changes));
  }
}
