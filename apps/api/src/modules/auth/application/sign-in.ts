import { Inject, Injectable } from '@nestjs/common';
import { UnauthenticatedError } from '../../../shared/errors.js';
import { USER_REPOSITORY, type UserRepository } from '../../users/domain/user.js';
import { PASSWORD_HASHER, type PasswordHasher } from '../domain/ports.js';
import { type IssuedSession, SessionIssuer } from './session-issuer.js';

export interface SignInCommand {
  readonly email: string;
  readonly password: string;
}

@Injectable()
export class SignIn {
  /** Verified against when there is no such user, so every failure takes as long. */
  private dummyHash: Promise<string> | undefined;

  constructor(
    @Inject(USER_REPOSITORY) private readonly users: UserRepository,
    @Inject(PASSWORD_HASHER) private readonly hasher: PasswordHasher,
    @Inject(SessionIssuer) private readonly sessions: SessionIssuer,
  ) {}

  /** One error for an unknown email and a wrong password. */
  async execute({ email, password }: SignInCommand): Promise<IssuedSession> {
    const user = await this.users.findByEmail(email);
    const hash = user?.passwordHash ?? (await (this.dummyHash ??= this.hasher.hash('no-user')));
    const valid = await this.hasher.verify(hash, password);
    if (!user || !valid) {
      throw new UnauthenticatedError('INVALID_CREDENTIALS', 'Wrong email or password');
    }
    return this.sessions.start(user);
  }
}
