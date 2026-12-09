import { Inject, Injectable } from '@nestjs/common';
import { UnauthenticatedError } from '../../../shared/errors.js';
import {
  type ProfileChanges,
  type User,
  USER_REPOSITORY,
  type UserRepository,
} from '../domain/user.js';

/** The signed-in user's own account: `GET /auth/me` and `PATCH /users/me`. */
@Injectable()
export class Profiles {
  constructor(@Inject(USER_REPOSITORY) private readonly users: UserRepository) {}

  async get(userId: string): Promise<User> {
    return orSignedOut(await this.users.findById(userId));
  }

  /**
   * Changing the time zone moves no dose already scheduled: those are instants. Treatments
   * created or edited afterwards use the new zone (Hito 3).
   */
  async update(userId: string, changes: ProfileChanges): Promise<User> {
    return orSignedOut(await this.users.update(userId, changes));
  }
}

/** A valid access token whose user is gone: the client must sign in again. */
function orSignedOut(user: User | null): User {
  if (!user) throw new UnauthenticatedError('UNAUTHENTICATED', 'The account no longer exists');
  return user;
}
