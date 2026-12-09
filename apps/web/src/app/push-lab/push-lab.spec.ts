import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideServiceWorker } from '@angular/service-worker';
import { PushLab } from './push-lab';

describe('PushLab', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [PushLab],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideServiceWorker('ngsw-worker.js', { enabled: false }),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  const text = (element: HTMLElement) => element.textContent ?? '';

  it('resumes the session from the refresh cookie and sends a test notification', async () => {
    const fixture = TestBed.createComponent(PushLab);
    const element = fixture.nativeElement as HTMLElement;
    http.expectOne('/api/auth/refresh').flush({
      accessToken: 'jwt',
      accessTokenExpiresAt: '',
      user: { id: 'u1', email: 'ana@example.com', name: 'Ana', timezone: 'UTC', createdAt: '' },
    });
    await fixture.whenStable();
    expect(text(element)).toContain('Sesión iniciada como Ana');

    const button = [...element.querySelectorAll('button')].find((b) =>
      text(b).includes('Probar notificación'),
    );
    button!.click();
    const request = http.expectOne('/api/notifications/test');
    expect(request.request.headers.get('Authorization')).toBe('Bearer jwt');
    request.flush({ sent: 1 });
    await fixture.whenStable();
    expect(text(element)).toContain('Enviada a 1 dispositivo(s)');
  });

  it('asks to sign in when there is no session', async () => {
    const fixture = TestBed.createComponent(PushLab);
    http
      .expectOne('/api/auth/refresh')
      .flush({ code: 'UNAUTHENTICATED' }, { status: 401, statusText: 'Unauthorized' });
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    expect(text(element)).toContain('Crear cuenta');
    expect(text(element)).not.toContain('Error');
  });
});
