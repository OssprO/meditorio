import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { MedicationDto, TreatmentDto } from '@meditorio/contracts';
import { Api } from '../core/api/api';
import { errorMessage } from '../core/api/errors';
import { Session } from '../core/auth/session';
import { formatDate, formatDateTime } from '../core/time';
import { Notices } from '../ui/notice';
import { ErrorPanel, Loading, ProgressBar } from '../ui/states';
import { describeSchedule, isActive, STATUS_CLASSES, STATUS_LABELS } from './describe';

@Component({
  selector: 'app-treatment-detail',
  imports: [RouterLink, ErrorPanel, Loading, ProgressBar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a
      class="mb-2 inline-flex min-h-12 items-center text-brand-800 underline"
      routerLink="/treatments"
    >
      ← Tratamientos
    </a>

    @if (treatment.hasValue()) {
      @let t = treatment.value();
      <header class="mb-4 space-y-2">
        <div class="flex items-start justify-between gap-3">
          <h1 class="text-2xl font-bold text-brand-900">{{ t.diagnosisName }}</h1>
          <span class="rounded-full px-3 py-1 text-sm" [class]="statusClass()">
            {{ statusLabel() }}
          </span>
        </div>
        <p class="text-slate-600">{{ date(t.startAt) }} – {{ date(t.endAt) }}</p>
        @if (t.notes) {
          <p class="text-slate-700">{{ t.notes }}</p>
        }
        <app-progress-bar [percent]="t.progress.percent" label="Progreso del tratamiento" />
        <p class="text-sm text-slate-600">
          {{ t.progress.taken }} tomadas · {{ t.progress.skipped }} omitidas ·
          {{ t.progress.missed }} olvidadas · {{ t.progress.open }} por tomar
        </p>
      </header>

      <h2 class="mb-2 text-lg font-semibold">Medicamentos</h2>
      <ul class="space-y-3">
        @for (medication of t.medications; track medication.id) {
          <li class="card space-y-2" [class.opacity-60]="medication.endedAt">
            <div class="flex items-start justify-between gap-3">
              <div>
                <h3 class="font-semibold">{{ medication.name }}</h3>
                <p class="text-slate-700">{{ medication.dosage }}</p>
              </div>
              <span class="text-sm font-semibold tabular-nums">
                {{ medication.progress.percent }} %
              </span>
            </div>
            <p class="text-sm text-slate-600">{{ schedule(medication) }}</p>
            <p class="text-sm text-slate-600">
              Primera toma: {{ dateTime(medication.firstDoseAt) }}
            </p>
            @if (medication.instructions) {
              <p class="text-sm text-slate-600">{{ medication.instructions }}</p>
            }
            @if (medication.endedAt; as endedAt) {
              <p class="text-sm text-slate-600">Quitado el {{ dateTime(endedAt) }}</p>
            }
            <app-progress-bar
              [percent]="medication.progress.percent"
              [label]="'Progreso de ' + medication.name"
            />
          </li>
        }
      </ul>

      @if (active()) {
        <div class="mt-6 grid gap-3">
          <a class="btn-primary text-center" [routerLink]="['/treatments', t.id, 'edit']">
            Editar tratamiento
          </a>
          <button class="btn-danger" type="button" (click)="confirming.set(true)">
            Cancelar tratamiento
          </button>
        </div>
      }

      @if (confirming()) {
        <div
          class="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/50 p-4 sm:items-center"
        >
          <section
            class="w-full max-w-md space-y-4 rounded-3xl bg-white p-6 shadow-xl"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="cancel-title"
          >
            <h2 id="cancel-title" class="text-xl font-bold">¿Cancelar «{{ t.diagnosisName }}»?</h2>
            <p class="text-slate-700">
              Ya no recibirás avisos de sus tomas pendientes. Lo que ya registraste se conserva.
            </p>
            <div class="grid gap-3">
              <button
                class="btn-danger"
                type="button"
                [disabled]="cancelling()"
                (click)="cancel(t.id)"
              >
                Sí, cancelar
              </button>
              <button class="btn-secondary" type="button" (click)="confirming.set(false)">
                No, mantenerlo
              </button>
            </div>
          </section>
        </div>
      }
    } @else if (treatment.error()) {
      <app-error-panel [message]="error()" (retry)="treatment.reload()" />
    } @else {
      <app-loading />
    }
  `,
})
export class TreatmentDetail {
  private readonly api = inject(Api);
  private readonly session = inject(Session);
  private readonly notices = inject(Notices);

  /** The route's `:id`. */
  readonly id = input.required<string>();

  protected readonly treatment = httpResource<TreatmentDto>(() => `/api/treatments/${this.id()}`);
  protected readonly confirming = signal(false);
  protected readonly cancelling = signal(false);
  protected readonly active = computed(
    () => this.treatment.hasValue() && isActive(this.treatment.value().status),
  );
  protected readonly statusLabel = computed(() =>
    this.treatment.hasValue() ? STATUS_LABELS[this.treatment.value().status] : '',
  );
  protected readonly statusClass = computed(() =>
    this.treatment.hasValue() ? STATUS_CLASSES[this.treatment.value().status] : '',
  );
  protected readonly error = computed(() => errorMessage(this.treatment.error()));

  private get zone(): string {
    return this.session.user()?.timezone ?? 'UTC';
  }

  protected date(instant: string): string {
    return formatDate(instant, this.zone);
  }

  protected dateTime(instant: string): string {
    return formatDateTime(instant, this.zone);
  }

  protected schedule(medication: MedicationDto): string {
    return describeSchedule(medication);
  }

  protected async cancel(id: string): Promise<void> {
    this.cancelling.set(true);
    try {
      this.treatment.set(await this.api.cancelTreatment(id));
      this.notices.info('Tratamiento cancelado.');
    } catch (error) {
      this.notices.error(errorMessage(error));
      this.treatment.reload();
    } finally {
      this.cancelling.set(false);
      this.confirming.set(false);
    }
  }
}
