// Errors the use cases throw. Plain classes, so domain and application code never import the
// web framework; ProblemDetailsFilter turns them into RFC 9457 responses. `code` is stable
// (the PWA branches on it) and `message` is for people.

export interface FieldError {
  readonly path: string;
  readonly message: string;
}

export abstract class AppError extends Error {
  abstract readonly status: number;

  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

/** 400: the request does not match its contract. */
export class RequestValidationError extends AppError {
  readonly status = 400;

  constructor(readonly errors: readonly FieldError[]) {
    super('VALIDATION_FAILED', 'The request does not match its contract');
  }
}

/** 401: no valid credentials or session. */
export class UnauthenticatedError extends AppError {
  readonly status = 401;
}

/** 403: the caller is known but may not do this (a wrong password when confirming). */
export class ForbiddenError extends AppError {
  readonly status = 403;
}

/** 404: it does not exist, or it is not the caller's (never reveal which). */
export class NotFoundError extends AppError {
  readonly status = 404;
}

/** 409: it contradicts the current state (an email already registered…). */
export class ConflictError extends AppError {
  readonly status = 409;
}

/** 503: a feature the server is not configured for (push without VAPID keys). */
export class UnavailableError extends AppError {
  readonly status = 503;
}
