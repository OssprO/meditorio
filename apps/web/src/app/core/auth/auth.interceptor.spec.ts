import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { authInterceptor } from './auth.interceptor';
import { Session } from './session';
import { authResponse } from '../../../testing/auth';

/** Lets the interceptor's promise chain reach the backend. */
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('authInterceptor', () => {
  let client: HttpClient;
  let http: HttpTestingController;
  let session: Session;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    client = TestBed.inject(HttpClient);
    http = TestBed.inject(HttpTestingController);
    session = TestBed.inject(Session);
    const signingIn = session.signIn({ email: 'ana@example.com', password: 'x' });
    http.expectOne('/api/auth/login').flush(authResponse('a1'));
    await signingIn;
  });
  afterEach(() => http.verify());

  it('sends the access token to the API, and nothing elsewhere', async () => {
    const api = firstValueFrom(client.get('/api/treatments'));
    const other = firstValueFrom(client.get('/icons/icon-192.png'));
    await settle();
    const icon = http.expectOne('/icons/icon-192.png');
    expect(icon.request.headers.has('Authorization')).toBe(false);
    icon.flush({});
    const request = http.expectOne('/api/treatments');
    expect(request.request.headers.get('Authorization')).toBe('Bearer a1');
    request.flush([]);
    await Promise.all([api, other]);
  });

  it('refreshes once on a 401 and retries every request that got one', async () => {
    const first = firstValueFrom(client.get('/api/treatments'));
    const second = firstValueFrom(client.get('/api/doses/today'));
    await settle();
    for (const url of ['/api/treatments', '/api/doses/today']) {
      http.expectOne(url).flush({}, { status: 401, statusText: 'Unauthorized' });
    }
    await settle();
    http.expectOne('/api/auth/refresh').flush(authResponse('a2'));
    await settle();
    for (const url of ['/api/treatments', '/api/doses/today']) {
      const retry = http.expectOne(url);
      expect(retry.request.headers.get('Authorization')).toBe('Bearer a2');
      retry.flush({ ok: true });
    }
    expect(await first).toEqual({ ok: true });
    expect(await second).toEqual({ ok: true });
  });

  it('sends the user to the login when the session cannot be refreshed', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const call = firstValueFrom(client.get('/api/treatments'));
    await settle();
    http.expectOne('/api/treatments').flush({}, { status: 401, statusText: 'Unauthorized' });
    await settle();
    http.expectOne('/api/auth/refresh').flush({}, { status: 401, statusText: 'Unauthorized' });
    await expect(call).rejects.toMatchObject({ status: 401 });
    expect(session.signedIn()).toBe(false);
    expect(navigate).toHaveBeenCalledWith('/login');
  });

  it('lets other errors through untouched', async () => {
    const call = firstValueFrom(client.get('/api/treatments/x'));
    await settle();
    http.expectOne('/api/treatments/x').flush({}, { status: 404, statusText: 'Not Found' });
    await expect(call).rejects.toMatchObject({ status: 404 });
  });
});
