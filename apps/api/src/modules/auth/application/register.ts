import { Inject, Injectable } from '@nestjs/common';
import { ConflictError } from '../../../shared/errors.js';
import { USER_REPOSITORY, type UserRepository } from '../../users/domain/user.js';
import { PASSWORD_HASHER, type PasswordHasher } from '../domain/ports.js';
import { type IssuedSession, SessionIssuer } from './session-issuer.js';

export interface RegisterCommand {
  /** Already normalized by the contract: trimmed, lower case. */
  readonly email: string;
  readonly name: string;
  readonly password: string;
  readonly timezone: string;
}

/**
 * Open registration (PLAN.md §0): anyone can create an account, and is signed in right away.
 * Saying that an email is taken does reveal it is registered; with open sign-up that cannot
 * be hidden anyway, and the attempt limit keeps it from being used to list accounts.
 */
@Injectable()
export class Register {
  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(SessionIssuer) private readonly sessions: SessionIssuer,
  ) {}

  async execute({ password, ...profile }: RegisterCommand): Promise<IssuedSession> {
    const user = await this.users.create({
      ...profile,
      passwordHash: await this.hasher.hash(password),
    });
    if (!user) {
      throw new ConflictError('EMAIL_TAKEN', 'An account with this email already exists');
    }
    return this.sessions.start(user);
  }
}
