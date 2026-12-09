import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { authInterceptor } from '../core/auth/auth.interceptor';
import { signedIn } from '../../testing/session';
import { TreatmentForm } from './treatment-form';

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('TreatmentForm', () => {
  let http: HttpTestingController;
  let element: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    await signedIn();
    const fixture = TestBed.createComponent(TreatmentForm);
    await fixture.whenStable();
    element = fixture.nativeElement as HTMLElement;
  });
  afterEach(() => http.verify());

  const button = (text: string) =>
    [...element.querySelectorAll('button')].find((b) => b.textContent?.trim() === text);
  const input = (label: string, scope: ParentNode = element) =>
    [...scope.querySelectorAll('label')]
      .find((l) => l.querySelector('.label')?.textContent?.trim() === label)
      ?.querySelector('input, textarea') as HTMLInputElement;
  async function type(field: HTMLInputElement, value: string): Promise<void> {
    field.value = value;
    field.dispatchEvent(new Event('input'));
    await settle();
  }

  it('does not move on without a diagnosis', async () => {
    button('Siguiente')?.click();
    await settle();
    expect(element.textContent).toContain('Escribe el diagnóstico o motivo.');
    expect(element.textContent).toContain('Paso 1 de 2');
  });

  it('creates a treatment after previewing its schedule', async () => {
    await type(input('Diagnóstico o motivo'), 'Gripe');
    await type(input('Inicio'), '2026-12-08T08:00');
    button('Siguiente')?.click();
    await settle();
    expect(element.textContent).toContain('Paso 2 de 2');

    await type(input('Nombre'), 'Amoxicilina');
    await type(input('Dosis'), '500 mg');
    button('12 h')?.click();
    await type(input('Durante cuántos días'), '5');
    expect(element.textContent).toContain('10 tomas en total');
    expect(element.textContent).toMatch(/termina el\s+sáb 12 dic, 20:00/);

    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    button('Crear')?.click();
    await settle();
    const request = http.expectOne({ method: 'POST', url: '/api/treatments' });
    expect(request.request.body).toMatchObject({
      diagnosisName: 'Gripe',
      startAt: '2026-12-08T08:00:00-06:00',
      medications: [
        {
          name: 'Amoxicilina',
          dosage: '500 mg',
          scheduleMode: 'INTERVAL',
          intervalHours: 12,
          durationDays: 5,
        },
      ],
    });
    request.flush({ id: 't1' });
    await settle();
    expect(navigate).toHaveBeenCalledWith(['/treatments', 't1']);
  });
});
