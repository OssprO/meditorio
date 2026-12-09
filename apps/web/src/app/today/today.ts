import { DOCUMENT } from '@angular/common';
import {
  afterRenderEffect,
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { type DoseAction, DoseStatus, type DoseDto } from '@meditorio/contracts';
import { errorMessage } from '../core/api/errors';
import { PushNotifications } from '../core/push/push-notifications';
import { formatDay, formatTime } from '../core/time';
import { Notices } from '../ui/notice';
import { ErrorPanel, Loading } from '../ui/states';
import { DoseCard } from './dose-card';
import { TodayStore } from './today-store';

/** Every few seconds the cards move from «Más tarde» to «Ahora» without asking the API. */
const TICK_MS = 15_000;
/** And every few minutes it asks again, for doses resolved elsewhere. */
const RELOAD_MS = 5 * 60_000;

const STATUS_LABELS: Record<DoseStatus, string> = {
  PENDING: 'Pendiente',
  SNOOZED: 'Pospuesta',
  TAKEN: 'Tomada',
  SKIPPED: 'Omitida',
  MISSED: 'Olvidada',
};

@Component({
  selector: 'app-today',
  imports: [DoseCard, ErrorPanel, Loading, RouterLink],
  providers: [TodayStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="mb-4">
      <h1 class="text-3xl font-bold text-brand-900">Hoy</h1>
      @if (store.view(); as view) {
        <p class="text-slate-600 first-letter:uppercase">{{ day() }}</p>
      }
    </header>

    @if (!push.active()) {
      <section class="mb-4 space-y-2 rounded-2xl bg-amber-50 p-4 text-amber-950" aria-live="polite">
        @if (!push.supported) {
          <p>
            Para recibir avisos con la app cerrada, instálala: en el menú del navegador elige
            «Agregar a la pantalla de inicio».
          </p>
        } @else if (push.permission() === 'denied') {
          <p>
            Bloqueaste las notificaciones. Actívalas en los permisos del sitio (el candado junto a
            la dirección) para recibir los avisos.
          </p>
        } @else {
          <p>Los avisos están apagados en este teléfono.</p>
          <button
            class="btn-primary w-full"
            type="button"
            [disabled]="enabling()"
            (click)="enablePush()"
          >
            Activar avisos
          </button>
        }
      </section>
    }

    @if (store.view(); as view) {
      @if (view.timeline.length === 0) {
        <section class="card space-y-3 text-center">
          <p class="text-lg">No tienes tomas hoy.</p>
          <a class="btn-primary inline-block" routerLink="/treatments/new">Nuevo tratamiento</a>
        </section>
      } @else {
        <section class="space-y-3" aria-labelledby="now-title">
          <h2 id="now-title" class="text-lg font-semibold">Ahora</h2>
          @for (dose of view.dueNow; track dose.id) {
            <app-dose-card
              [id]="'dose-' + dose.id"
              [dose]="dose"
              [timezone]="view.timezone"
              [now]="store.now()"
              [busy]="store.busy().has(dose.id)"
              [highlighted]="dose.id === doseId()"
              (act)="act(dose, $event)"
            />
          } @empty {
            <p class="card text-slate-600">Nada pendiente por ahora.</p>
          }
        </section>

        @if (view.upcoming.length) {
          <section class="mt-6 space-y-3" aria-labelledby="later-title">
            <h2 id="later-title" class="text-lg font-semibold">Más tarde</h2>
            @for (dose of view.upcoming; track dose.id) {
              <app-dose-card
                [id]="'dose-' + dose.id"
                [dose]="dose"
                [timezone]="view.timezone"
                [now]="store.now()"
                [busy]="store.busy().has(dose.id)"
                [highlighted]="dose.id === doseId()"
                (act)="act(dose, $event)"
              />
            }
          </section>
        }

        <section class="mt-6" aria-labelledby="timeline-title">
          <h2 id="timeline-title" class="mb-3 text-lg font-semibold">Tu día</h2>
          <ol class="card relative space-y-3 border-l-0">
            @for (dose of view.timeline; track dose.id) {
              <li class="flex items-center gap-3">
                <span class="w-14 shrink-0 font-semibold tabular-nums">
                  {{ time(dose.scheduledAt, view.timezone) }}
                </span>
                <span
                  class="size-3 shrink-0 rounded-full"
                  [class]="dotClass(dose.status)"
                  aria-hidden="true"
                ></span>
                <span class="min-w-0 flex-1 truncate">
                  {{ dose.medicationName }} · {{ dose.dosage }}
                </span>
                <span class="text-sm text-slate-500">{{ label(dose.status) }}</span>
                @if (dose.status === missed) {
                  <button
                    class="inline-flex min-h-12 items-center px-2 text-sm font-semibold text-brand-800 underline"
                    type="button"
                    [disabled]="store.busy().has(dose.id)"
                    (click)="act(dose, 'take')"
                  >
                    La tomé
                  </button>
                }
              </li>
            }
          </ol>
        </section>
      }
    } @else if (store.loadError(); as message) {
      <app-error-panel [message]="message" (retry)="store.load()" />
    } @else {
      <app-loading />
    }
  `,
})
export class Today {
  protected readonly store = inject(TodayStore);
  protected readonly push = inject(PushNotifications);
  private readonly notices = inject(Notices);
  private readonly document = inject(DOCUMENT);

  /** From a notification: `/today?doseId=…`. */
  readonly doseId = input<string>();

  protected readonly missed = DoseStatus.MISSED;
  protected readonly enabling = signal(false);
  protected readonly day = computed(() => {
    const view = this.store.view();
    return view ? formatDay(this.store.now(), view.timezone) : '';
  });

  constructor() {
    const tick = setInterval(() => this.store.now.set(new Date()), TICK_MS);
    const reload = setInterval(() => void this.store.load(), RELOAD_MS);
    const onVisible = (): void => {
      if (this.document.visibilityState === 'visible') void this.store.load();
    };
    this.document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(tick);
      clearInterval(reload);
      this.document.removeEventListener('visibilitychange', onVisible);
    });

    // First load, then again whenever a push arrives or a notification button is used.
    effect(() => {
      this.push.outsideChanges();
      untracked(() => void this.store.load());
    });

    // A notification opened the app on a dose: bring it into view.
    let scrolledTo: string | undefined;
    afterRenderEffect(() => {
      const id = this.doseId();
      if (!id || id === scrolledTo || !this.store.view()) return;
      const card = this.document.getElementById(`dose-${id}`);
      if (!card) return;
      scrolledTo = id;
      card.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
    });
  }

  protected async act(dose: DoseDto, action: DoseAction): Promise<void> {
    const error = await this.store.act(dose, action);
    if (error) this.notices.error(error);
    else void this.push.closeShown(dose.id);
  }

  protected async enablePush(): Promise<void> {
    this.enabling.set(true);
    try {
      await this.push.enable();
      this.notices.info('Avisos activados en este teléfono.');
    } catch (error) {
      this.notices.error(errorMessage(error));
    } finally {
      this.enabling.set(false);
    }
  }

  protected time(instant: string, timezone: string): string {
    return formatTime(instant, timezone);
  }

  protected label(status: DoseStatus): string {
    return STATUS_LABELS[status];
  }

  protected dotClass(status: DoseStatus): string {
    switch (status) {
      case DoseStatus.TAKEN:
        return 'bg-brand-600';
      case DoseStatus.SKIPPED:
        return 'bg-slate-400';
      case DoseStatus.MISSED:
        return 'bg-red-600';
      default:
        return 'border-2 border-brand-600 bg-white';
    }
  }
}
