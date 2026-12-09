import { HttpTestingController } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Session } from '../app/core/auth/session';
import { authResponse } from './auth';

/** Signs Ana in (zone America/Mexico_City) through the testing backend. */
export async function signedIn(): Promise<void> {
  const signingIn = TestBed.inject(Session).signIn({ email: 'ana@example.com', password: 'x' });
  TestBed.inject(HttpTestingController).expectOne('/api/auth/login').flush(authResponse('a1'));
  await signingIn;
}
