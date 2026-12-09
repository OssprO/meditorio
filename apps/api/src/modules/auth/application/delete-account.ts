import { Inject, Injectable } from '@nestjs/common';
import { ForbiddenError, UnauthenticatedError } from '../../../shared/errors.js';
import { USER_REPOSITORY, type UserRepository } from '../../users/domain/user.js';
import { PASSWORD_HASHER, type PasswordHasher } from '../domain/ports.js';

/**
 * Erases the signed-in user's account and everything in it: sessions, devices, treatments and
 * doses. The password is asked again, so an unlocked phone is not enough. Copies already in the
 * backups are not touched: they expire with the backups (the privacy notice says so).
 */
@Injectable()
export class DeleteAccount {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
  ) {}

  async execute(userId: string, password: string): Promise<void> {
    const user = await this.users.findById(userId);
    if (!user) throw new UnauthenticatedError('UNAUTHENTICATED', 'The account no longer exists');
    // 403, not 401: the session is fine, and a 401 would make the PWA try to refresh it.
    if (!(await this.hasher.verify(user.passwordHash, password))) {
      throw new ForbiddenError('WRONG_PASSWORD', 'The password is not correct');
    }
    await this.users.delete(user.id);
  }
}
