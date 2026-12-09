import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ProblemDetails } from '@meditorio/contracts';
import type { Response } from 'express';
import { STATUS_CODES } from 'node:http';
import { AppError, RequestValidationError } from '../../shared/errors.js';

/** Codes for errors Nest or Express raise themselves (unknown route, rate limit, bad JSON…). */
const CODE_BY_STATUS: Partial<Record<number, string>> = {
  [HttpStatus.BAD_REQUEST]: 'BAD_REQUEST',
  [HttpStatus.UNAUTHORIZED]: 'UNAUTHENTICATED',
  [HttpStatus.FORBIDDEN]: 'FORBIDDEN',
  [HttpStatus.NOT_FOUND]: 'NOT_FOUND',
  [HttpStatus.CONFLICT]: 'CONFLICT',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'PAYLOAD_TOO_LARGE',
  [HttpStatus.TOO_MANY_REQUESTS]: 'TOO_MANY_REQUESTS',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'SERVICE_UNAVAILABLE',
};

/**
 * Turns every error into RFC 9457 Problem Details with a stable `code`: the use cases' own
 * errors (`AppError`), Nest's and Express'. Anything unexpected becomes a 500 whose details
 * stay in the logs.
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const problem = this.toProblem(exception);
    host
      .switchToHttp()
      .getResponse<Response>()
      .status(problem.status)
      .type('application/problem+json')
      .json(problem);
  }

  private toProblem(exception: unknown): ProblemDetails {
    if (exception instanceof AppError) {
      const errors = exception instanceof RequestValidationError ? [...exception.errors] : null;
      return {
        ...problem(exception.status, exception.code, exception.message),
        ...(errors && { errors }),
      };
    }
    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (status >= 500) this.logger.error(exception);
      return problem(
        status,
        codeOf(exception) ?? CODE_BY_STATUS[status] ?? `HTTP_${status}`,
        exception.message,
      );
    }
    const clientStatus = clientErrorStatus(exception);
    if (clientStatus) {
      return problem(clientStatus, CODE_BY_STATUS[clientStatus] ?? `HTTP_${clientStatus}`);
    }
    this.logger.error(exception);
    return problem(HttpStatus.INTERNAL_SERVER_ERROR, 'INTERNAL_ERROR');
  }
}

/** A `code` the thrower put in the exception's body: `new ConflictException({ code, message })`. */
function codeOf(exception: HttpException): string | null {
  const body = exception.getResponse();
  const code = typeof body === 'object' && body !== null ? (body as { code?: unknown }).code : null;
  return typeof code === 'string' ? code : null;
}

/**
 * The status of a client error raised by Express middleware (body-parser's "payload too
 * large", for one). Those are `http-errors` objects, not Nest exceptions; they carry a 4xx
 * `status` and mark it safe to show with `expose`.
 */
function clientErrorStatus(exception: unknown): number | null {
  const { status, expose } = (exception ?? {}) as { status?: unknown; expose?: unknown };
  return typeof status === 'number' && status >= 400 && status < 500 && expose === true
    ? status
    : null;
}

function problem(status: number, code: string, detail?: string): ProblemDetails {
  return {
    type: 'about:blank',
    title: STATUS_CODES[status] ?? 'Error',
    status,
    code,
    ...(detail && { detail }),
  };
}
