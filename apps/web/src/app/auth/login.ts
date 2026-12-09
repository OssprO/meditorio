import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { email, form, FormField, required, submit } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import { errorMessage } from '../core/api/errors';
import { safeNextUrl } from '../core/auth/guards';
import { Session } from '../core/auth/session';
import { FieldErrors } from '../ui/field-errors';
import { Brand } from './brand';

@Component({
  selector: 'app-login',
  imports: [FormField, FieldErrors, RouterLink, Brand],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-8 p-6">
      <app-brand />
      @if (deleted()) {
        <p class="rounded-xl bg-brand-50 p-3 text-brand-900" role="status">
          Tu cuenta y todos sus datos se borraron.
        </p>
      }
      <form class="space-y-4" novalidate (submit)="$event.preventDefault(); signIn()">
        <h2 class="text-xl font-semibold">Entrar</h2>
        <label class="block">
          <span class="label">Correo</span>
          <input class="input" type="email" autocomplete="email" [formField]="credentials.email" />
          <app-field-errors [field]="credentials.email" />
        </label>
        <label class="block">
          <span class="label">Contraseña</span>
          <input
            class="input"
            type="password"
            autocomplete="current-password"
            [formField]="credentials.password"
          />
          <app-field-errors [field]="credentials.password" />
        </label>
        @if (error(); as message) {
          <p class="rounded-xl bg-red-50 p-3 text-red-900" role="alert">{{ message }}</p>
        }
        <button class="btn-primary w-full" type="submit" [disabled]="credentials().submitting()">
          {{ credentials().submitting() ? 'Entrando…' : 'Entrar' }}
        </button>
      </form>
      <p class="text-center text-slate-600">
        ¿No tienes cuenta?
        <a class="font-semibold text-brand-800 underline" routerLink="/register">Crea una</a>
      </p>
      <a
        class="mx-auto inline-flex min-h-12 items-center text-sm text-slate-600 underline"
        routerLink="/privacidad"
      >
        Aviso de privacidad
      </a>
    </main>
  `,
})
export class Login {
  private readonly session = inject(Session);
  private readonly router = inject(Router);

  /** Where to go after signing in (`?next=`), set by the guard. */
  readonly next = input<string>();
  /** Set after «Borrar mi cuenta» (`?deleted=1`). */
  readonly deleted = input<string>();

  private readonly model = signal({ email: '', password: '' });
  protected readonly credentials = form(this.model, (path) => {
    required(path.email, { message: 'Escribe tu correo.' });
    email(path.email, { message: 'Ese correo no parece válido.' });
    required(path.password, { message: 'Escribe tu contraseña.' });
  });
  protected readonly error = signal<string | null>(null);

  protected signIn(): Promise<boolean> {
    return submit(this.credentials, async () => {
      this.error.set(null);
      try {
        await this.session.signIn(this.model());
        await this.router.navigateByUrl(safeNextUrl(this.next()));
      } catch (error) {
        this.error.set(errorMessage(error));
      }
      return undefined;
    });
  }
}
