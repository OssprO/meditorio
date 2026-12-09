import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { authInterceptor } from '../core/auth/auth.interceptor';
import { dose, today } from '../../testing/doses';
import { signedIn } from '../../testing/session';
import { Today } from './today';

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('Today', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-08T14:05:00Z'));
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        provideServiceWorker('ngsw-worker.js', { enabled: false }),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    await signedIn();
  });
  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });

  async function render(response = today()): Promise<HTMLElement> {
    const fixture = TestBed.createComponent(Today);
    await settle();
    http.expectOne('/api/doses/today').flush(response);
    await settle();
    await fixture.whenStable();
    return fixture.nativeElement as HTMLElement;
  }

  it('invites to create a treatment when the day is empty', async () => {
    const element = await render();
    expect(element.textContent).toContain('No tienes tomas hoy.');
    expect(element.textContent).toContain('Para recibir avisos con la app cerrada, instálala');
  });

  it('shows what is due with its three buttons, and what comes later without snooze', async () => {
    const element = await render(
      today({
        dueNow: [dose('a', { medicationName: 'Amoxicilina' })],
        upcoming: [
          dose('b', {
            medicationName: 'Paracetamol',
            scheduledAt: '2026-12-08T22:00:00Z',
            effectiveAt: '2026-12-08T22:00:00Z',
          }),
        ],
      }),
    );
    const now = element.querySelector('[aria-labelledby="now-title"]');
    const later = element.querySelector('[aria-labelledby="later-title"]');
    expect(now?.textContent).toContain('Amoxicilina');
    expect(now?.textContent).toContain('08:00');
    expect(buttons(now)).toEqual(['Tomada', '+10 min', 'Omitir']);
    expect(later?.textContent).toContain('16:00');
    expect(buttons(later)).toEqual(['Tomada', 'Omitir']);
  });

  it('takes a dose from its card', async () => {
    const element = await render(today({ dueNow: [dose('a', { medicationName: 'Amoxicilina' })] }));
    const take = [...element.querySelectorAll('button')].find(
      (b) => b.textContent?.trim() === 'Tomada',
    );
    take?.click();
    await settle();
    const request = http.expectOne({ method: 'POST', url: '/api/doses/a/take' });
    expect(request.request.headers.get('Authorization')).toBe('Bearer a1');
    request.flush(dose('a', { status: 'TAKEN' }));
    await settle();
    http
      .expectOne('/api/doses/today')
      .flush(today({ completed: [dose('a', { status: 'TAKEN' })] }));
    await settle();
    expect(element.textContent).toContain('Nada pendiente por ahora.');
    expect(element.textContent).toContain('Tomada');
  });
});

function buttons(section: Element | null): string[] {
  return [...(section?.querySelectorAll('button') ?? [])].map((b) => b.textContent?.trim() ?? '');
}
