import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import {
  type AuthResponse,
  loginRequestSchema,
  registerRequestSchema,
  type UserDto,
} from '@meditorio/contracts';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { type AuthUser, CurrentUser, Public } from '../../../platform/http/auth.js';
import { ZodValidationPipe } from '../../../platform/http/zod-validation.pipe.js';
import { UnauthenticatedError } from '../../../shared/errors.js';
import { Profiles } from '../../users/application/profiles.js';
import { toUserDto } from '../../users/http/user.presenter.js';
import { RefreshSession } from '../application/refresh-session.js';
import { Register } from '../application/register.js';
import type { IssuedSession } from '../application/session-issuer.js';
import { SignIn } from '../application/sign-in.js';
import { SignOut } from '../application/sign-out.js';
import { LoginThrottlerGuard } from './login-throttler.guard.js';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './refresh-cookie.js';

/**
 * Register, login and refresh answer `{ accessToken, accessTokenExpiresAt, user }` and set
 * the refresh token in an httpOnly cookie. The PWA keeps the access token in memory only and,
 * on load or when it expires, calls refresh: the cookie is the whole persistent session.
 */
@Controller('auth')
export class AuthController {
  constructor(
    @Inject(Register) private readonly register: Register,
    @Inject(SignIn) private readonly signIn: SignIn,
    @Inject(RefreshSession) private readonly refreshSession: RefreshSession,
    @Inject(SignOut) private readonly signOut: SignOut,
    @Inject(Profiles) private readonly profiles: Profiles,
  ) {}

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('register')
  async registerUser(
    @Body(new ZodValidationPipe(registerRequestSchema))
    body: z.output<typeof registerRequestSchema>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse> {
    return respond(response, await this.register.execute(body));
  }

  @Public()
  @UseGuards(LoginThrottlerGuard)
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(
    @Body(new ZodValidationPipe(loginRequestSchema)) body: z.output<typeof loginRequestSchema>,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse> {
    return respond(response, await this.signIn.execute(body));
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<AuthResponse> {
    const token = readRefreshCookie(request);
    try {
      if (!token) throw new UnauthenticatedError('SESSION_INVALID', 'There is no session');
      return respond(response, await this.refreshSession.execute(token));
    } catch (error) {
      // A cookie that no longer works is dropped, so the browser stops sending it.
      if (error instanceof UnauthenticatedError) clearRefreshCookie(response);
      throw error;
    }
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    await this.signOut.execute(readRefreshCookie(request));
    clearRefreshCookie(response);
  }

  @Get('me')
  async me(@CurrentUser() user: AuthUser): Promise<UserDto> {
    return toUserDto(await this.profiles.get(user.id));
  }
}

function respond(response: Response, session: IssuedSession): AuthResponse {
  setRefreshCookie(response, session.refreshToken.token, session.refreshToken.expiresAt);
  return {
    accessToken: session.accessToken.token,
    accessTokenExpiresAt: session.accessToken.expiresAt.toISOString(),
    user: toUserDto(session.user),
  };
}
