import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TreatmentStatus, type TreatmentSummaryDto } from '@meditorio/contracts';
import { errorMessage } from '../core/api/errors';
import { Session } from '../core/auth/session';
import { formatDate } from '../core/time';
import { ErrorPanel, Loading, ProgressBar } from '../ui/states';
import { STATUS_CLASSES, STATUS_LABELS } from './describe';

type Tab = 'active' | 'past';

@Component({
  selector: 'app-treatment-list',
  imports: [RouterLink, ErrorPanel, Loading, ProgressBar],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="mb-4 flex items-center justify-between gap-3">
      <h1 class="text-3xl font-bold text-brand-900">Tratamientos</h1>
      <a class="btn-primary" routerLink="/treatments/new">Nuevo</a>
    </header>

    <div class="mb-4 grid grid-cols-2 rounded-xl bg-slate-200 p-1" role="tablist">
      @for (option of tabs; track option.id) {
        <button
          class="min-h-12 rounded-lg font-semibold"
          [class]="tab() === option.id ? 'bg-white text-brand-900 shadow-sm' : 'text-slate-600'"
          type="button"
          role="tab"
          [attr.aria-selected]="tab() === option.id"
          (click)="tab.set(option.id)"
        >
          {{ option.label }}
        </button>
      }
    </div>

    @if (treatments.hasValue()) {
      <ul class="space-y-3">
        @for (treatment of shown(); track treatment.id) {
          <li>
            <a class="card block space-y-3" [routerLink]="['/treatments', treatment.id]">
              <div class="flex items-start justify-between gap-3">
                <div>
                  <h2 class="text-lg font-semibold">{{ treatment.diagnosisName }}</h2>
                  <p class="text-sm text-slate-600">
                    {{ date(treatment.startAt) }} – {{ date(treatment.endAt) }}
                  </p>
                </div>
                <span class="rounded-full px-3 py-1 text-sm" [class]="statusClass(treatment)">
                  {{ statusLabel(treatment) }}
                </span>
              </div>
              <app-progress-bar
                [percent]="treatment.progress.percent"
                [label]="'Progreso de ' + treatment.diagnosisName"
              />
              <p class="text-sm text-slate-600">
                {{ treatment.progress.taken }} de {{ treatment.progress.total }} tomas ·
                {{ treatment.progress.percent }} %
              </p>
            </a>
          </li>
        } @empty {
          <li class="card space-y-3 text-center">
            @if (tab() === 'active') {
              <p>No tienes tratamientos activos.</p>
              <a class="btn-primary inline-block" routerLink="/treatments/new">
                Crear el primero
              </a>
            } @else {
              <p>Aquí aparecerán los tratamientos terminados o cancelados.</p>
            }
          </li>
        }
      </ul>
    } @else if (treatments.error()) {
      <app-error-panel [message]="error()" (retry)="treatments.reload()" />
    } @else {
      <app-loading />
    }
  `,
})
export class TreatmentList {
  private readonly session = inject(Session);

  protected readonly tabs: { id: Tab; label: string }[] = [
    { id: 'active', label: 'Activos' },
    { id: 'past', label: 'Pasados' },
  ];
  protected readonly tab = signal<Tab>('active');
  protected readonly treatments = httpResource<TreatmentSummaryDto[]>(() => '/api/treatments');
  protected readonly shown = computed(() => {
    const all = this.treatments.hasValue() ? this.treatments.value() : [];
    const active = this.tab() === 'active';
    return all.filter((t) => (t.status === TreatmentStatus.ACTIVE) === active);
  });
  protected readonly error = computed(() => errorMessage(this.treatments.error()));

  protected date(instant: string): string {
    return formatDate(instant, this.session.user()?.timezone ?? 'UTC');
  }

  protected statusLabel(treatment: TreatmentSummaryDto): string {
    return STATUS_LABELS[treatment.status];
  }

  protected statusClass(treatment: TreatmentSummaryDto): string {
    return STATUS_CLASSES[treatment.status];
  }
}
