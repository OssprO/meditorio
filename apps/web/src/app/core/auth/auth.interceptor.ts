import {
  HttpErrorResponse,
  type HttpEvent,
  type HttpHandlerFn,
  type HttpInterceptorFn,
  type HttpRequest,
} from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, from, type Observable, switchMap, throwError } from 'rxjs';
import { Session } from './session';

/**
 * Adds the access token to every `/api` call. A 401 means it expired in flight: refresh once
 * and retry; if the refresh fails too, the session is over and the user signs in again.
 */
export const authInterceptor: HttpInterceptorFn = (request, next) => {
  if (!request.url.startsWith('/api/')) return next(request);
  const session = inject(Session);
  const router = inject(Router);

  return from(session.accessToken()).pipe(
    switchMap((token) => send(request, token, next)),
    catchError((error: unknown) => {
      if (!(error instanceof HttpErrorResponse) || error.status !== 401 || !session.signedIn()) {
        return throwError(() => error);
      }
      return from(session.refresh()).pipe(
        switchMap((token) => {
          if (token) return send(request, token, next);
          void router.navigateByUrl('/login');
          return throwError(() => error);
        }),
      );
    }),
  );
};

function send(
  request: HttpRequest<unknown>,
  token: string | null,
  next: HttpHandlerFn,
): Observable<HttpEvent<unknown>> {
  return next(
    token ? request.clone({ setHeaders: { Authorization: `Bearer ${token}` } }) : request,
  );
}
