import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import {
  email,
  form,
  FormField,
  maxLength,
  minLength,
  required,
  submit,
} from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import {
  canonicalTimeZone,
  DEFAULT_TIME_ZONE,
  PASSWORD_MAX_LENGTH,
  PASSWORD_MIN_LENGTH,
} from '@meditorio/contracts';
import { errorMessage } from '../core/api/errors';
import { Session } from '../core/auth/session';
import { FieldErrors } from '../ui/field-errors';
import { Brand } from './brand';

/** The phone's zone, or Mexico City's when the browser does not say. */
export function browserTimeZone(): string {
  return canonicalTimeZone(Intl.DateTimeFormat().resolvedOptions().timeZone) ?? DEFAULT_TIME_ZONE;
}

@Component({
  selector: 'app-register',
  imports: [FormField, FieldErrors, RouterLink, Brand],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-8 p-6">
      <app-brand />
      <form class="space-y-4" novalidate (submit)="$event.preventDefault(); create()">
        <h2 class="text-xl font-semibold">Crear cuenta</h2>
        <label class="block">
          <span class="label">Tu nombre</span>
          <input class="input" type="text" autocomplete="name" [formField]="account.name" />
          <app-field-errors [field]="account.name" />
        </label>
        <label class="block">
          <span class="label">Correo</span>
          <input class="input" type="email" autocomplete="email" [formField]="account.email" />
          <app-field-errors [field]="account.email" />
        </label>
        <label class="block">
          <span class="label">Contraseña</span>
          <input
            class="input"
            type="password"
            autocomplete="new-password"
            [formField]="account.password"
          />
          <span class="hint">Al menos {{ minPassword }} caracteres.</span>
          <app-field-errors [field]="account.password" />
        </label>
        <p class="text-sm text-slate-600">
          Zona horaria: <strong>{{ model().timezone }}</strong>. Puedes cambiarla en tu perfil.
        </p>
        @if (error(); as message) {
          <p class="rounded-xl bg-red-50 p-3 text-red-900" role="alert">{{ message }}</p>
        }
        <button class="btn-primary w-full" type="submit" [disabled]="account().submitting()">
          {{ account().submitting() ? 'Creando…' : 'Crear cuenta' }}
        </button>
      </form>
      <p class="text-center text-slate-600">
        ¿Ya tienes cuenta?
        <a class="font-semibold text-brand-800 underline" routerLink="/login">Entra</a>
      </p>
      <p class="text-center text-sm text-slate-600">
        Qué guardamos y cómo borrarlo:
        <a class="inline-flex min-h-12 items-center underline" routerLink="/privacidad">
          aviso de privacidad
        </a>
      </p>
    </main>
  `,
})
export class Register {
  private readonly session = inject(Session);
  private readonly router = inject(Router);

  protected readonly minPassword = PASSWORD_MIN_LENGTH;
  protected readonly model = signal({
    name: '',
    email: '',
    password: '',
    timezone: browserTimeZone(),
  });
  protected readonly account = form(this.model, (path) => {
    required(path.name, { message: 'Escribe tu nombre.' });
    maxLength(path.name, 80, { message: 'Máximo 80 caracteres.' });
    required(path.email, { message: 'Escribe tu correo.' });
    email(path.email, { message: 'Ese correo no parece válido.' });
    required(path.password, { message: 'Escribe una contraseña.' });
    minLength(path.password, PASSWORD_MIN_LENGTH, {
      message: `Usa al menos ${PASSWORD_MIN_LENGTH} caracteres.`,
    });
    maxLength(path.password, PASSWORD_MAX_LENGTH, {
      message: `Máximo ${PASSWORD_MAX_LENGTH} caracteres.`,
    });
  });
  protected readonly error = signal<string | null>(null);

  protected create(): Promise<boolean> {
    return submit(this.account, async () => {
      this.error.set(null);
      try {
        await this.session.register(this.model());
        await this.router.navigateByUrl('/today');
      } catch (error) {
        this.error.set(errorMessage(error));
      }
      return undefined;
    });
  }
}
