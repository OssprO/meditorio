import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { SwPush } from '@angular/service-worker';
import type {
  AuthResponse,
  CreateTreatmentRequest,
  ProblemDetails,
  TestNotificationResponse,
  VapidPublicKeyResponse,
} from '@meditorio/contracts';
import { firstValueFrom } from 'rxjs';

/** Chrome on Android tells how many buttons a notification may have (PLAN.md Hito 3). */
const maxActions = (globalThis.Notification as { maxActions?: number } | undefined)?.maxActions;

/**
 * Hito 3's push lab: just enough PWA to prove, on a real phone, that notifications arrive
 * with the app closed and that their buttons work. Hito 4 replaces it with the real app.
 */
@Component({
  selector: 'app-push-lab',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <section class="w-full space-y-4 rounded-2xl bg-white p-5 shadow-sm">
      <h2 class="text-lg font-semibold text-brand-900">Prueba de avisos</h2>

      @if (!token()) {
        <form class="space-y-3" (submit)="$event.preventDefault(); signIn()">
          <input
            class="w-full rounded-xl border border-slate-300 px-4 py-3"
            type="email"
            autocomplete="email"
            placeholder="Correo"
            aria-label="Correo"
            [value]="email()"
            (input)="email.set($any($event.target).value)"
          />
          <input
            class="w-full rounded-xl border border-slate-300 px-4 py-3"
            type="password"
            autocomplete="current-password"
            placeholder="Contraseña (8 caracteres o más)"
            aria-label="Contraseña"
            [value]="password()"
            (input)="password.set($any($event.target).value)"
          />
          <div class="flex gap-3">
            <button class="btn-primary flex-1" type="submit" [disabled]="busy()">Entrar</button>
            <button
              class="btn-secondary flex-1"
              type="button"
              [disabled]="busy()"
              (click)="signUp()"
            >
              Crear cuenta
            </button>
          </div>
        </form>
      } @else {
        <p class="text-sm text-slate-600">Sesión iniciada como {{ userName() }}.</p>
        <dl class="grid grid-cols-2 gap-1 text-sm">
          <dt class="text-slate-500">Service worker</dt>
          <dd>{{ swEnabled ? 'activo' : 'no disponible' }}</dd>
          <dt class="text-slate-500">Permiso</dt>
          <dd>{{ permission() }}</dd>
          <dt class="text-slate-500">Botones máximos</dt>
          <dd>{{ maxActions ?? 'desconocido' }}</dd>
        </dl>
        <button class="btn-primary w-full" type="button" [disabled]="busy()" (click)="enable()">
          Activar avisos en este teléfono
        </button>
        <button class="btn-secondary w-full" type="button" [disabled]="busy()" (click)="test()">
          Probar notificación
        </button>
        <button class="btn-secondary w-full" type="button" [disabled]="busy()" (click)="schedule()">
          Programar una toma de prueba en 2 minutos
        </button>
      }

      @if (message(); as text) {
        <p
          class="rounded-xl bg-brand-50 p-3 text-sm text-brand-900"
          role="status"
          aria-live="polite"
        >
          {{ text }}
        </p>
      }
    </section>
  `,
})
export class PushLab {
  private readonly http = inject(HttpClient);
  private readonly swPush = inject(SwPush);

  protected readonly swEnabled = this.swPush.isEnabled;
  protected readonly maxActions = maxActions;
  protected readonly email = signal('');
  protected readonly password = signal('');
  protected readonly token = signal<string | null>(null);
  protected readonly userName = signal('');
  protected readonly permission = signal(globalThis.Notification?.permission ?? 'no soportado');
  protected readonly busy = signal(false);
  protected readonly message = signal<string | null>(null);

  constructor() {
    // The refresh cookie may still hold a session from an earlier visit.
    void this.run(() => this.startSession('/api/auth/refresh', {}), { quiet: true });
  }

  protected signIn(): Promise<void> {
    return this.run(() =>
      this.startSession('/api/auth/login', { email: this.email(), password: this.password() }),
    );
  }

  protected signUp(): Promise<void> {
    return this.run(() =>
      this.startSession('/api/auth/register', {
        email: this.email(),
        name: this.email().split('@')[0] ?? 'Yo',
        password: this.password(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    );
  }

  /** Asks for permission, subscribes this browser and registers it with the API. */
  protected enable(): Promise<void> {
    return this.run(async () => {
      if (!this.swEnabled)
        throw new Error('Instala o abre la app desde HTTPS para activar avisos.');
      const { publicKey } = await firstValueFrom(
        this.http.get<VapidPublicKeyResponse>('/api/notifications/vapid-public-key'),
      );
      const subscription = await this.swPush.requestSubscription({ serverPublicKey: publicKey });
      this.permission.set(Notification.permission);
      await firstValueFrom(
        this.http.post('/api/notifications/subscriptions', subscription.toJSON(), this.auth()),
      );
      this.message.set('Avisos activados en este teléfono.');
    });
  }

  protected test(): Promise<void> {
    return this.run(async () => {
      const { sent } = await firstValueFrom(
        this.http.post<TestNotificationResponse>('/api/notifications/test', {}, this.auth()),
      );
      this.message.set(
        sent > 0
          ? `Enviada a ${sent} dispositivo(s). Prueba también con la app cerrada.`
          : 'No hay dispositivos con avisos activos: actívalos primero.',
      );
    });
  }

  /** A one-dose treatment due in 2 minutes: close the app and wait for its notification. */
  protected schedule(): Promise<void> {
    return this.run(async () => {
      const due = new Date(Date.now() + 2 * 60_000);
      due.setSeconds(0, 0);
      const body: CreateTreatmentRequest = {
        diagnosisName: 'Prueba de avisos',
        startAt: due.toISOString(),
        medications: [
          {
            name: 'Toma de prueba',
            dosage: '1 tableta',
            scheduleMode: 'INTERVAL',
            intervalHours: 24,
            durationDays: 1,
          },
        ],
      };
      await firstValueFrom(this.http.post('/api/treatments', body, this.auth()));
      const time = due.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' });
      this.message.set(
        `Toma programada a las ${time}. Cierra la app y espera el aviso; prueba sus botones.`,
      );
    });
  }

  private async startSession(url: string, body: object): Promise<void> {
    const session = await firstValueFrom(this.http.post<AuthResponse>(url, body));
    this.token.set(session.accessToken);
    this.userName.set(session.user.name);
    this.message.set(null);
  }

  private auth() {
    return { headers: { Authorization: `Bearer ${this.token() ?? ''}` } };
  }

  private async run(action: () => Promise<void>, options = { quiet: false }): Promise<void> {
    this.busy.set(true);
    try {
      await action();
    } catch (error) {
      if (!options.quiet) this.message.set(describe(error));
    } finally {
      this.busy.set(false);
    }
  }
}

function describe(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    const problem = error.error as Partial<ProblemDetails> | null;
    if (error.status === 401) return 'Sesión vencida o datos incorrectos: entra de nuevo.';
    return `Error ${error.status}${problem?.code ? ` (${problem.code})` : ''}.`;
  }
  return error instanceof Error ? error.message : 'Algo salió mal.';
}
