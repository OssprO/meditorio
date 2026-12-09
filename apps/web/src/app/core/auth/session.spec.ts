import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { authResponse } from '../../../testing/auth';
import { Session } from './session';

describe('Session', () => {
  let session: Session;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    session = TestBed.inject(Session);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('restores the session the refresh cookie holds', async () => {
    const restoring = session.restore();
    http.expectOne({ method: 'POST', url: '/api/auth/refresh' }).flush(authResponse('a1'));
    await restoring;
    expect(session.signedIn()).toBe(true);
    expect(session.user()?.name).toBe('Ana');
  });

  it('starts signed out when there is no session, or no connection', async () => {
    let restoring = session.restore();
    http
      .expectOne('/api/auth/refresh')
      .flush({ code: 'SESSION_INVALID' }, { status: 401, statusText: 'Unauthorized' });
    await restoring;
    expect(session.signedIn()).toBe(false);

    restoring = session.restore();
    http.expectOne('/api/auth/refresh').error(new ProgressEvent('error'));
    await expect(restoring).resolves.toBeUndefined();
    expect(session.signedIn()).toBe(false);
  });

  it('refreshes once for everyone who asks at the same time', async () => {
    const first = session.refresh();
    const second = session.refresh();
    await Promise.resolve();
    http.expectOne('/api/auth/refresh').flush(authResponse('a2'));
    expect(await first).toBe('a2');
    expect(await second).toBe('a2');
  });

  it('serialises refreshes across tabs with a Web Lock', async () => {
    const request = vi.fn((_name: string, task: () => Promise<unknown>) => task());
    vi.stubGlobal('navigator', { ...navigator, locks: { request } });
    try {
      const refreshing = session.refresh();
      await Promise.resolve();
      http.expectOne('/api/auth/refresh').flush(authResponse('a3'));
      await refreshing;
      expect(request).toHaveBeenCalledWith('meditorio-refresh', expect.any(Function));
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('gives the token while it is fresh and refreshes it in its last minute', async () => {
    const signingIn = session.signIn({ email: 'ana@example.com', password: 'x' });
    http.expectOne('/api/auth/login').flush(authResponse('a1', 90_000));
    await signingIn;

    expect(await session.accessToken()).toBe('a1');
    const later = session.accessToken(Date.now() + 45_000);
    await Promise.resolve();
    http.expectOne('/api/auth/refresh').flush(authResponse('a2'));
    expect(await later).toBe('a2');
  });

  it('signs out locally even if the server cannot be reached', async () => {
    const signingIn = session.signIn({ email: 'ana@example.com', password: 'x' });
    http.expectOne('/api/auth/login').flush(authResponse('a1'));
    await signingIn;

    const signingOut = session.signOut();
    http.expectOne('/api/auth/logout').error(new ProgressEvent('error'));
    await expect(signingOut).rejects.toBeDefined();
    expect(session.signedIn()).toBe(false);
  });
});
