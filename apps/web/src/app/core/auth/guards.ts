import { inject } from '@angular/core';
import type { CanActivateFn } from '@angular/router';
import { Router } from '@angular/router';
import { Session } from './session';

/** Signed-in pages. The session was restored at start-up (`provideAppInitializer`). */
export const signedInGuard: CanActivateFn = (_route, state) =>
  inject(Session).signedIn() ||
  inject(Router).createUrlTree(['/login'], { queryParams: { next: state.url } });

/** Login and registration: a signed-in user goes straight to «Hoy». */
export const signedOutGuard: CanActivateFn = () =>
  !inject(Session).signedIn() || inject(Router).createUrlTree(['/today']);

/** Only paths inside the app: `?next=https://evil.example` must not redirect out. */
export function safeNextUrl(next: string | null | undefined): string {
  return next?.startsWith('/') && !next.startsWith('//') ? next : '/today';
}
