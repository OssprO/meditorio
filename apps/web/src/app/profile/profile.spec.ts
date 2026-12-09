import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { authInterceptor } from '../core/auth/auth.interceptor';
import { Session } from '../core/auth/session';
import { signedIn } from '../../testing/session';
import { Profile } from './profile';

const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('Profile: deleting the account', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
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
  afterEach(() => http.verify());

  let fixture: ReturnType<typeof TestBed.createComponent<Profile>>;

  async function render(): Promise<HTMLElement> {
    fixture = TestBed.createComponent(Profile);
    await settle();
    http.expectOne('/api/notifications/subscriptions').flush([]);
    http.expectOne('/api/health').flush({ status: 'ok', version: '1.2.0' });
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    button(page, 'Borrar mi cuenta').click();
    await fixture.whenStable();
    return page;
  }

  function button(page: HTMLElement, text: string): HTMLButtonElement {
    const found = [...page.querySelectorAll('button')].find((b) => b.textContent.includes(text));
    if (!found) throw new Error(`No button «${text}»`);
    return found;
  }

  async function confirm(page: HTMLElement, password: string): Promise<void> {
    const input = page.querySelector<HTMLInputElement>('[role=alertdialog] input')!;
    input.value = password;
    input.dispatchEvent(new Event('input'));
    await settle();
    button(page, 'Sí, borrar mi cuenta').click();
    await settle();
  }

  it('keeps the account and says so when the password is wrong', async () => {
    const page = await render();
    expect(page.textContent).toContain('¿Borrar tu cuenta?');
    await confirm(page, 'wrong');
    const request = http.expectOne('/api/users/me');
    expect(request.request.method).toBe('DELETE');
    expect(request.request.body).toEqual({ password: 'wrong' });
    request.flush(
      { status: 403, code: 'WRONG_PASSWORD' },
      { status: 403, statusText: 'Forbidden' },
    );
    await settle();
    await fixture.whenStable();

    expect(page.textContent).toContain('La contraseña no es correcta.');
    expect(TestBed.inject(Session).signedIn()).toBe(true);
  });

  it('signs out and goes to the login page once the account is gone', async () => {
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    const page = await render();
    await confirm(page, 'correct horse');
    http.expectOne('/api/users/me').flush(null, { status: 204, statusText: 'No Content' });
    await settle();

    expect(TestBed.inject(Session).signedIn()).toBe(false);
    expect(navigate).toHaveBeenCalledWith('/login?deleted=1');
  });
});
