import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideServiceWorker } from '@angular/service-worker';
import { Home } from './home';

describe('Home', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [Home],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideServiceWorker('ngsw-worker.js', { enabled: false }),
      ],
    });
  });

  it('shows the version the API reports', async () => {
    const fixture = TestBed.createComponent(Home);
    // The request is pending until the test answers it: whenStable() would wait forever.
    TestBed.tick();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/health')
      .flush({ status: 'ok', version: '1.2.3', uptimeSeconds: 1, timestamp: '' });
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('versión 1.2.3');
  });

  it('says so when the API does not answer', async () => {
    const fixture = TestBed.createComponent(Home);
    // The request is pending until the test answers it: whenStable() would wait forever.
    TestBed.tick();
    TestBed.inject(HttpTestingController)
      .expectOne('/api/health')
      .flush(null, { status: 502, statusText: 'Bad Gateway' });
    await fixture.whenStable();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('Sin conexión');
  });
});
