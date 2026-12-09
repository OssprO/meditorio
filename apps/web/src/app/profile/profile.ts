import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  resource,
  signal,
} from '@angular/core';
import { form, FormField, maxLength, required, submit } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import { type HealthResponse, ScheduleMode } from '@meditorio/contracts';
import { Api } from '../core/api/api';
import { errorMessage } from '../core/api/errors';
import { Session } from '../core/auth/session';
import { PushNotifications } from '../core/push/push-notifications';
import { formatDate, formatTime } from '../core/time';
import { FieldErrors } from '../ui/field-errors';
import { Notices } from '../ui/notice';
import { deviceLabel } from './device-label';

/** Chrome on Android tells how many buttons a notification may have (PLAN.md Hito 3). */
const maxActions = (globalThis.Notification as { maxActions?: number } | undefined)?.maxActions;

function timeZones(current: string): string[] {
  const all =
    typeof Intl.supportedValuesOf === 'function' ? Intl.supportedValuesOf('timeZone') : [];
  return all.includes(current) ? all : [current, ...all];
}

@Component({
  selector: 'app-profile',
  imports: [FormField, FieldErrors, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h1 class="mb-4 text-3xl font-bold text-brand-900">Perfil</h1>

    <form class="card mb-6 space-y-4" novalidate (submit)="$event.preventDefault(); saveProfile()">
      <h2 class="text-lg font-semibold">Tus datos</h2>
      <p class="text-sm text-slate-600">{{ session.user()?.email }}</p>
      <label class="block">
        <span class="label">Nombre</span>
        <input class="input" type="text" autocomplete="name" [formField]="profile.name" />
        <app-field-errors [field]="profile.name" />
      </label>
      <label class="block">
        <span class="label">Zona horaria</span>
        <select class="input" [formField]="profile.timezone">
          @for (zone of zones; track zone) {
            <option [value]="zone">{{ zone }}</option>
          }
        </select>
        <span class="hint">
          Se usa al crear o editar tratamientos; las tomas ya programadas no se mueven.
        </span>
      </label>
      <button class="btn-primary w-full" type="submit" [disabled]="profile().submitting()">
        Guardar
      </button>
    </form>

    <section class="card mb-6 space-y-4" aria-labelledby="push-title">
      <h2 id="push-title" class="text-lg font-semibold">Avisos en este teléfono</h2>
      <p aria-live="polite">
        @if (push.active()) {
          <span class="font-semibold text-brand-800">Activados.</span>
        } @else if (!push.supported) {
          Instala la app («Agregar a la pantalla de inicio») para recibir avisos.
        } @else if (push.permission() === 'denied') {
          Bloqueados en el navegador: actívalos en los permisos del sitio.
        } @else {
          Apagados.
        }
      </p>
      @if (push.active()) {
        <div class="grid gap-3">
          <button class="btn-secondary" type="button" [disabled]="busy()" (click)="test()">
            Probar notificación
          </button>
          <button class="btn-secondary" type="button" [disabled]="busy()" (click)="scheduleTest()">
            Programar una toma de prueba en 2 minutos
          </button>
          <button class="btn-ghost" type="button" [disabled]="busy()" (click)="disablePush()">
            Apagar avisos aquí
          </button>
        </div>
      } @else if (push.supported && push.permission() !== 'denied') {
        <button class="btn-primary w-full" type="button" [disabled]="busy()" (click)="enablePush()">
          Activar avisos en este teléfono
        </button>
      }
      <details class="text-sm text-slate-600">
        <summary class="cursor-pointer">Detalles técnicos</summary>
        <dl class="mt-2 grid grid-cols-2 gap-1">
          <dt>Service worker</dt>
          <dd>{{ push.supported ? 'activo' : 'no disponible' }}</dd>
          <dt>Permiso</dt>
          <dd>{{ push.permission() }}</dd>
          <dt>Botones máximos</dt>
          <dd>{{ maxActions ?? 'desconocido' }}</dd>
          <dt>Versión</dt>
          <dd>{{ version() }}</dd>
        </dl>
      </details>
    </section>

    <section class="card mb-6 space-y-3" aria-labelledby="devices-title">
      <h2 id="devices-title" class="text-lg font-semibold">Dispositivos con avisos</h2>
      @if (devices.hasValue()) {
        <ul class="divide-y divide-slate-100">
          @for (device of devices.value(); track device.id) {
            <li class="flex items-center justify-between gap-3 py-3">
              <div>
                <p class="font-medium">
                  {{ label(device.userAgent) }}
                  @if (device.id === push.deviceId()) {
                    <span class="ml-1 rounded-full bg-brand-100 px-2 text-xs text-brand-900">
                      este
                    </span>
                  }
                </p>
                <p class="text-sm text-slate-500">Desde {{ date(device.createdAt) }}</p>
              </div>
              <button
                class="min-h-12 px-2 text-sm font-semibold text-red-700 underline"
                type="button"
                [disabled]="busy()"
                (click)="removeDevice(device.id)"
              >
                Quitar
              </button>
            </li>
          } @empty {
            <li class="py-2 text-slate-600">Ningún dispositivo recibe avisos todavía.</li>
          }
        </ul>
      } @else if (devices.error()) {
        <p class="text-red-800">No se pudo cargar la lista.</p>
      } @else {
        <p class="text-slate-500">Cargando…</p>
      }
    </section>

    <button class="btn-danger w-full" type="button" [disabled]="busy()" (click)="signOut()">
      Cerrar sesión
    </button>

    <div class="mt-6 flex flex-wrap justify-between gap-2 text-sm">
      <a
        class="inline-flex min-h-12 items-center text-slate-600 underline"
        routerLink="/privacidad"
      >
        Aviso de privacidad
      </a>
      <button
        class="inline-flex min-h-12 items-center font-semibold text-red-700 underline"
        type="button"
        [disabled]="busy()"
        (click)="askToDelete()"
      >
        Borrar mi cuenta
      </button>
    </div>

    @if (deleting()) {
      <div
        class="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/50 p-4 sm:items-center"
      >
        <form
          class="w-full max-w-md space-y-4 rounded-3xl bg-white p-6 shadow-xl"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="delete-title"
          aria-describedby="delete-text"
          novalidate
          (submit)="$event.preventDefault(); deleteAccount()"
        >
          <h2 id="delete-title" class="text-xl font-bold">¿Borrar tu cuenta?</h2>
          <p id="delete-text" class="text-slate-700">
            Se borran para siempre tus tratamientos, tus tomas y tus dispositivos. No se puede
            deshacer.
          </p>
          <label class="block">
            <span class="label">Escribe tu contraseña para confirmar</span>
            <input
              class="input"
              type="password"
              autocomplete="current-password"
              [value]="password()"
              (input)="password.set($any($event.target).value)"
            />
          </label>
          @if (deleteError(); as message) {
            <p class="rounded-xl bg-red-50 p-3 text-red-900" role="alert">{{ message }}</p>
          }
          <div class="grid gap-3">
            <button class="btn-danger" type="submit" [disabled]="busy() || !password()">
              {{ busy() ? 'Borrando…' : 'Sí, borrar mi cuenta' }}
            </button>
            <button class="btn-secondary" type="button" (click)="deleting.set(false)">
              No, conservarla
            </button>
          </div>
        </form>
      </div>
    }
  `,
})
export class Profile {
  protected readonly session = inject(Session);
  protected readonly push = inject(PushNotifications);
  private readonly api = inject(Api);
  private readonly notices = inject(Notices);
  private readonly router = inject(Router);

  protected readonly maxActions = maxActions;
  protected readonly busy = signal(false);
  protected readonly deleting = signal(false);
  protected readonly password = signal('');
  protected readonly deleteError = signal<string | null>(null);
  protected readonly zones = timeZones(this.session.user()?.timezone ?? 'UTC');

  private readonly model = signal({
    name: this.session.user()?.name ?? '',
    timezone: this.session.user()?.timezone ?? 'UTC',
  });
  protected readonly profile = form(this.model, (path) => {
    required(path.name, { message: 'Escribe tu nombre.' });
    maxLength(path.name, 80, { message: 'Máximo 80 caracteres.' });
  });

  protected readonly devices = resource({
    params: () => ({ device: this.push.deviceId() }),
    loader: () => this.api.devices(),
  });
  private readonly health = httpResource<HealthResponse>(() => '/api/health');
  protected readonly version = computed(() =>
    this.health.hasValue() ? this.health.value().version : '—',
  );

  protected label(userAgent: string | null): string {
    return deviceLabel(userAgent);
  }

  protected date(instant: string): string {
    return formatDate(instant, this.session.user()?.timezone ?? 'UTC');
  }

  protected saveProfile(): Promise<boolean> {
    return submit(this.profile, async () => {
      try {
        this.session.updateUser(await this.api.updateMe(this.model()));
        this.notices.info('Datos guardados.');
      } catch (error) {
        this.notices.error(errorMessage(error));
      }
      return undefined;
    });
  }

  protected enablePush(): Promise<void> {
    return this.run(async () => {
      await this.push.enable();
      this.devices.reload();
      this.notices.info('Avisos activados en este teléfono.');
    });
  }

  protected disablePush(): Promise<void> {
    return this.run(async () => {
      await this.push.disable();
      this.devices.reload();
      this.notices.info('Avisos apagados en este teléfono.');
    });
  }

  protected test(): Promise<void> {
    return this.run(async () => {
      const sent = await this.push.sendTest();
      this.notices.info(
        sent > 0
          ? `Enviada a ${sent} dispositivo(s). Prueba también con la app cerrada.`
          : 'Ningún dispositivo la recibió: activa los avisos primero.',
      );
    });
  }

  /** A one-dose treatment due in 2 minutes: close the app and wait for its notification. */
  protected scheduleTest(): Promise<void> {
    return this.run(async () => {
      const due = new Date(Date.now() + 2 * 60_000);
      due.setSeconds(0, 0);
      await this.api.createTreatment({
        diagnosisName: 'Prueba de avisos',
        startAt: due.toISOString(),
        medications: [
          {
            name: 'Toma de prueba',
            dosage: '1 tableta',
            scheduleMode: ScheduleMode.INTERVAL,
            intervalHours: 24,
            durationDays: 1,
          },
        ],
      });
      const time = formatTime(due, this.session.user()?.timezone ?? 'UTC');
      this.notices.info(`Toma programada a las ${time}. Cierra la app y espera el aviso.`);
    });
  }

  protected removeDevice(id: string): Promise<void> {
    return this.run(async () => {
      if (id === this.push.deviceId()) await this.push.disable();
      else await this.api.removeDevice(id);
      this.devices.reload();
    });
  }

  /** Turns this device's notifications off first: the next person here must not get them. */
  protected signOut(): Promise<void> {
    return this.run(async () => {
      await this.push.disable();
      await this.session.signOut().catch(() => undefined);
      await this.router.navigateByUrl('/login');
    });
  }

  protected askToDelete(): void {
    this.password.set('');
    this.deleteError.set(null);
    this.deleting.set(true);
  }

  /** The API deletes the devices too; this browser only has to drop its subscription. */
  protected async deleteAccount(): Promise<void> {
    this.busy.set(true);
    this.deleteError.set(null);
    try {
      await this.api.deleteAccount(this.password());
    } catch (error) {
      this.deleteError.set(errorMessage(error));
      this.busy.set(false);
      return;
    }
    await this.push.forget();
    this.session.expire();
    this.busy.set(false);
    await this.router.navigateByUrl('/login?deleted=1');
  }

  private async run(task: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    try {
      await task();
    } catch (error) {
      this.notices.error(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
