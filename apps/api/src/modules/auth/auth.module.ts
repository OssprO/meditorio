import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { UsersModule } from '../users/users.module.js';
import { DeleteAccount } from './application/delete-account.js';
import { PurgeExpiredSessions } from './application/purge-expired-sessions.js';
import { RefreshSession } from './application/refresh-session.js';
import { Register } from './application/register.js';
import { SessionIssuer } from './application/session-issuer.js';
import { SignIn } from './application/sign-in.js';
import { SignOut } from './application/sign-out.js';
import {
  ACCESS_TOKEN_SERVICE,
  PASSWORD_HASHER,
  REFRESH_TOKEN_REPOSITORY,
  SECRET_GENERATOR,
} from './domain/ports.js';
import { AccountController } from './http/account.controller.js';
import { AccessTokenGuard } from './http/access-token.guard.js';
import { AuthController } from './http/auth.controller.js';
import { LoginThrottlerGuard } from './http/login-throttler.guard.js';
import { Argon2PasswordHasher } from './infrastructure/argon2-password-hasher.js';
import { CryptoSecretGenerator } from './infrastructure/crypto-secret-generator.js';
import { JoseAccessTokenService } from './infrastructure/jose-access-token.service.js';
import { PrismaRefreshTokenRepository } from './infrastructure/prisma-refresh-token.repository.js';
import { SessionJobs } from './jobs/session.jobs.js';

@Module({
  imports: [UsersModule],
  controllers: [AuthController, AccountController],
  providers: [
    Register,
    SignIn,
    RefreshSession,
    SignOut,
    DeleteAccount,
    SessionIssuer,
    PurgeExpiredSessions,
    SessionJobs,
    LoginThrottlerGuard,
    { provide: PASSWORD_HASHER, useClass: Argon2PasswordHasher },
    { provide: ACCESS_TOKEN_SERVICE, useClass: JoseAccessTokenService },
    { provide: SECRET_GENERATOR, useClass: CryptoSecretGenerator },
    { provide: REFRESH_TOKEN_REPOSITORY, useClass: PrismaRefreshTokenRepository },
    // Every route of every module requires a session unless it is @Public().
    { provide: APP_GUARD, useClass: AccessTokenGuard },
  ],
})
export class AuthModule {}
