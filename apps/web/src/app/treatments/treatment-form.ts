import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  type OnInit,
  signal,
} from '@angular/core';
import {
  applyEach,
  type ChildFieldContext,
  form,
  FormField,
  max,
  maxLength,
  min,
  required,
  submit,
  validate,
} from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';
import {
  MAX_DOSES_PER_MEDICATION,
  MAX_DURATION_DAYS,
  MAX_FIXED_TIMES,
  MAX_INTERVAL_HOURS,
  MAX_MEDICATIONS_PER_TREATMENT,
  type ProblemDetails,
  ScheduleMode,
  updateTreatmentRequestSchema,
} from '@meditorio/contracts';
import { HttpErrorResponse } from '@angular/common/http';
import { Api } from '../core/api/api';
import { errorMessage } from '../core/api/errors';
import { Session } from '../core/auth/session';
import { formatDateTime, nowLocalInput } from '../core/time';
import { FieldErrors } from '../ui/field-errors';
import { Notices } from '../ui/notice';
import { ErrorPanel, Loading } from '../ui/states';
import { days } from './describe';
import {
  doseCount,
  emptyMedication,
  type MedicationModel,
  modelFromTreatment,
  newTreatmentModel,
  previewSchedule,
  toTreatmentRequest,
  type TreatmentModel,
} from './treatment-model';

const INTERVAL_PRESETS = [4, 6, 8, 12, 24];

/**
 * «Nuevo / Editar tratamiento», in two steps: the treatment, then its medications with a
 * live preview of the schedule. Editing changes only future pending doses (PLAN.md §0).
 */
@Component({
  selector: 'app-treatment-form',
  imports: [FormField, FieldErrors, RouterLink, ErrorPanel, Loading],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <a
      class="mb-2 inline-flex min-h-12 items-center text-brand-800 underline"
      [routerLink]="backLink()"
      >← Volver</a
    >
    <h1 class="mb-1 text-2xl font-bold text-brand-900">
      {{ id() ? 'Editar tratamiento' : 'Nuevo tratamiento' }}
    </h1>
    <p class="mb-4 text-sm text-slate-600">Paso {{ step() }} de 2 · horas en {{ zone() }}</p>

    @if (loadError(); as message) {
      <app-error-panel [message]="message" (retry)="load()" />
    } @else if (!ready()) {
      <app-loading />
    } @else {
      <form novalidate (submit)="$event.preventDefault(); save()">
        @if (step() === 1) {
          <section class="space-y-4" aria-label="El tratamiento">
            <label class="block">
              <span class="label">Diagnóstico o motivo</span>
              <input class="input" type="text" [formField]="treatment.diagnosisName" />
              <app-field-errors [field]="treatment.diagnosisName" />
            </label>
            <label class="block">
              <span class="label">Inicio</span>
              <input class="input" type="datetime-local" [formField]="treatment.start" />
              <span class="hint"
                >Cada medicamento empieza aquí, salvo que le pongas otra hora.</span
              >
              <app-field-errors [field]="treatment.start" />
            </label>
            <label class="block">
              <span class="label">Notas (opcional)</span>
              <textarea class="input" rows="3" [formField]="treatment.notes"></textarea>
              <app-field-errors [field]="treatment.notes" />
            </label>
            <button class="btn-primary w-full" type="button" (click)="next()">Siguiente</button>
          </section>
        } @else {
          <section class="space-y-4" aria-label="Medicamentos">
            @for (medication of treatment.medications; track $index; let i = $index) {
              @let value = model().medications[i];
              <fieldset class="card space-y-3">
                <legend class="sr-only">Medicamento {{ i + 1 }}</legend>
                <div class="flex items-center justify-between">
                  <h2 class="font-semibold">Medicamento {{ i + 1 }}</h2>
                  @if (model().medications.length > 1) {
                    <button
                      class="inline-flex min-h-12 items-center px-2 text-sm font-semibold text-red-700 underline"
                      type="button"
                      (click)="removeMedication(i)"
                    >
                      Quitar
                    </button>
                  }
                </div>
                <label class="block">
                  <span class="label">Nombre</span>
                  <input class="input" type="text" [formField]="medication.name" />
                  <app-field-errors [field]="medication.name" />
                </label>
                <label class="block">
                  <span class="label">Dosis</span>
                  <input
                    class="input"
                    type="text"
                    placeholder="1 tableta, 5 ml…"
                    [formField]="medication.dosage"
                  />
                  <app-field-errors [field]="medication.dosage" />
                </label>

                <div
                  class="grid grid-cols-2 rounded-xl bg-slate-200 p-1"
                  role="radiogroup"
                  aria-label="Cómo se toma"
                >
                  @for (mode of modes; track mode.id) {
                    <button
                      class="min-h-12 rounded-lg text-sm font-semibold"
                      [class]="
                        value?.scheduleMode === mode.id
                          ? 'bg-white text-brand-900 shadow-sm'
                          : 'text-slate-600'
                      "
                      type="button"
                      role="radio"
                      [attr.aria-checked]="value?.scheduleMode === mode.id"
                      (click)="medication.scheduleMode().value.set(mode.id)"
                    >
                      {{ mode.label }}
                    </button>
                  }
                </div>

                @if (value?.scheduleMode === interval) {
                  <label class="block">
                    <span class="label">Cada cuántas horas</span>
                    <input
                      class="input"
                      type="number"
                      inputmode="numeric"
                      [formField]="medication.intervalHours"
                    />
                    <app-field-errors [field]="medication.intervalHours" />
                  </label>
                  <div class="flex flex-wrap gap-2" aria-label="Intervalos comunes">
                    @for (hours of presets; track hours) {
                      <button
                        class="min-h-12 rounded-full border px-4 text-sm"
                        [class]="
                          value?.intervalHours === hours
                            ? 'border-brand-700 bg-brand-50 font-semibold'
                            : 'border-slate-300'
                        "
                        type="button"
                        (click)="medication.intervalHours().value.set(hours)"
                      >
                        {{ hours }} h
                      </button>
                    }
                  </div>
                } @else {
                  <div>
                    <span class="label">Horas del día</span>
                    <div class="mt-1 flex gap-2">
                      <input
                        #time
                        class="input mt-0"
                        type="time"
                        value="08:00"
                        aria-label="Hora a agregar"
                      />
                      <button
                        class="btn-secondary shrink-0"
                        type="button"
                        (click)="addTime(i, time.value)"
                      >
                        Agregar
                      </button>
                    </div>
                    <ul class="mt-2 flex flex-wrap gap-2" aria-label="Horas elegidas">
                      @for (time of value?.fixedTimes; track time) {
                        <li>
                          <button
                            class="min-h-12 rounded-full bg-brand-100 px-4 text-sm font-semibold text-brand-900"
                            type="button"
                            [attr.aria-label]="'Quitar ' + time"
                            (click)="removeTime(i, time)"
                          >
                            {{ time }} ✕
                          </button>
                        </li>
                      }
                    </ul>
                    <app-field-errors [field]="medication.fixedTimes" />
                  </div>
                }

                <label class="block">
                  <span class="label">Durante cuántos días</span>
                  <input
                    class="input"
                    type="number"
                    inputmode="numeric"
                    [formField]="medication.durationDays"
                  />
                  <app-field-errors [field]="medication.durationDays" />
                </label>
                <label class="block">
                  <span class="label">Primera toma (opcional)</span>
                  <input class="input" type="datetime-local" [formField]="medication.firstDose" />
                  <span class="hint">Vacío: al inicio del tratamiento.</span>
                </label>
                <label class="block">
                  <span class="label">Indicaciones (opcional)</span>
                  <input
                    class="input"
                    type="text"
                    placeholder="Con alimentos…"
                    [formField]="medication.instructions"
                  />
                  <app-field-errors [field]="medication.instructions" />
                </label>

                @if (preview().medications[i]; as p) {
                  <p class="rounded-xl bg-brand-50 p-3 text-sm text-brand-900">
                    {{ p.doses }} tomas · de {{ dateTime(p.first) }} a {{ dateTime(p.last) }}
                  </p>
                }
              </fieldset>
            }

            @if (model().medications.length < maxMedications) {
              <button class="btn-secondary w-full" type="button" (click)="addMedication()">
                + Agregar medicamento
              </button>
            }

            <section class="card space-y-2" aria-labelledby="preview-title" aria-live="polite">
              <h2 id="preview-title" class="font-semibold">Vista previa del cronograma</h2>
              @if (preview().endAt; as endAt) {
                <p>
                  <strong>{{ preview().total }}</strong> tomas en total · termina el
                  <strong>{{ dateTime(endAt) }}</strong>
                </p>
                <ol class="space-y-1 text-sm text-slate-700">
                  @for (dose of preview().next; track $index) {
                    <li class="flex gap-3">
                      <span class="w-32 shrink-0 tabular-nums">{{ dateTime(dose.at) }}</span>
                      <span class="truncate">{{ dose.name }}</span>
                    </li>
                  }
                </ol>
              } @else {
                <p class="text-sm text-slate-600">Completa los datos para ver las tomas.</p>
              }
              @if (id()) {
                <p class="text-sm text-slate-600">
                  Al guardar solo cambian las tomas futuras pendientes; lo ya registrado se queda.
                </p>
              }
            </section>

            @if (error(); as message) {
              <div class="rounded-xl bg-red-50 p-3 text-red-900" role="alert">
                <p>{{ message }}</p>
                @for (detail of errorDetails(); track $index) {
                  <p class="text-sm">· {{ detail }}</p>
                }
              </div>
            }

            <div class="grid grid-cols-2 gap-3">
              <button class="btn-secondary" type="button" (click)="step.set(1)">Atrás</button>
              <button class="btn-primary" type="submit" [disabled]="treatment().submitting()">
                {{ treatment().submitting() ? 'Guardando…' : id() ? 'Guardar cambios' : 'Crear' }}
              </button>
            </div>
          </section>
        }
      </form>
    }
  `,
})
export class TreatmentForm implements OnInit {
  private readonly api = inject(Api);
  private readonly session = inject(Session);
  private readonly router = inject(Router);
  private readonly notices = inject(Notices);

  /** The route's `:id` when editing. */
  readonly id = input<string>();

  protected readonly zone = computed(() => this.session.user()?.timezone ?? 'UTC');
  protected readonly modes = [
    { id: ScheduleMode.INTERVAL, label: 'Cada X horas' },
    { id: ScheduleMode.FIXED_TIMES, label: 'Horas específicas' },
  ];
  protected readonly interval = ScheduleMode.INTERVAL;
  protected readonly presets = INTERVAL_PRESETS;
  protected readonly maxMedications = MAX_MEDICATIONS_PER_TREATMENT;

  protected readonly step = signal<1 | 2>(1);
  protected readonly ready = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly error = signal<string | null>(null);
  protected readonly errorDetails = signal<string[]>([]);
  protected readonly backLink = computed(() =>
    this.id() ? ['/treatments', this.id()] : ['/treatments'],
  );

  protected readonly model = signal<TreatmentModel>(newTreatmentModel(this.zone()));
  protected readonly treatment = form(this.model, (path) => {
    required(path.diagnosisName, { message: 'Escribe el diagnóstico o motivo.' });
    maxLength(path.diagnosisName, 120, { message: 'Máximo 120 caracteres.' });
    required(path.start, { message: 'Elige cuándo empieza.' });
    maxLength(path.notes, 1000, { message: 'Máximo 1000 caracteres.' });
    applyEach(path.medications, (medication) => {
      required(medication.name, { message: 'Escribe el nombre.' });
      maxLength(medication.name, 120, { message: 'Máximo 120 caracteres.' });
      required(medication.dosage, { message: 'Escribe la dosis.' });
      maxLength(medication.dosage, 80, { message: 'Máximo 80 caracteres.' });
      maxLength(medication.instructions, 500, { message: 'Máximo 500 caracteres.' });
      const isInterval = ({ valueOf }: ChildFieldContext<number>): boolean =>
        valueOf(medication.scheduleMode) === ScheduleMode.INTERVAL;
      required(medication.intervalHours, {
        message: 'Escribe cada cuántas horas.',
        when: isInterval,
      });
      min(medication.intervalHours, 1, { message: 'Al menos cada hora.', when: isInterval });
      max(medication.intervalHours, MAX_INTERVAL_HOURS, {
        message: `Máximo cada ${MAX_INTERVAL_HOURS} h.`,
        when: isInterval,
      });
      validate(medication.intervalHours, ({ value, valueOf }) =>
        valueOf(medication.scheduleMode) === ScheduleMode.INTERVAL && !Number.isInteger(value())
          ? { kind: 'integer', message: 'Usa horas completas.' }
          : undefined,
      );
      validate(medication.fixedTimes, ({ value, valueOf }) => {
        if (valueOf(medication.scheduleMode) !== ScheduleMode.FIXED_TIMES) return undefined;
        if (value().length === 0) return { kind: 'required', message: 'Agrega al menos una hora.' };
        if (value().length > MAX_FIXED_TIMES) {
          return { kind: 'max', message: `Máximo ${MAX_FIXED_TIMES} horas al día.` };
        }
        return undefined;
      });
      required(medication.durationDays, { message: 'Escribe cuántos días.' });
      min(medication.durationDays, 1, { message: 'Al menos 1 día.' });
      max(medication.durationDays, MAX_DURATION_DAYS, {
        message: `Máximo ${days(MAX_DURATION_DAYS)}.`,
      });
      validate(medication.durationDays, ({ value, valueOf }) => {
        if (!Number.isInteger(value())) return { kind: 'integer', message: 'Usa días completos.' };
        const count = doseCount({
          ...emptyMedication(),
          scheduleMode: valueOf(medication.scheduleMode),
          intervalHours: valueOf(medication.intervalHours),
          fixedTimes: valueOf(medication.fixedTimes),
          durationDays: value(),
        });
        return count > MAX_DOSES_PER_MEDICATION
          ? {
              kind: 'max',
              message: `Son ${count} tomas; el máximo es ${MAX_DOSES_PER_MEDICATION}.`,
            }
          : undefined;
      });
    });
  });
  protected readonly preview = computed(() => previewSchedule(this.model(), this.zone()));

  ngOnInit(): void {
    void this.load();
  }

  protected async load(): Promise<void> {
    const id = this.id();
    if (!id) {
      this.ready.set(true);
      return;
    }
    this.loadError.set(null);
    try {
      this.model.set(modelFromTreatment(await this.api.getTreatment(id), this.zone()));
      this.ready.set(true);
    } catch (error) {
      this.loadError.set(errorMessage(error));
    }
  }

  /** Step 1 must be right before step 2. */
  protected next(): void {
    const fields = [this.treatment.diagnosisName, this.treatment.start, this.treatment.notes];
    for (const field of fields) field().markAsTouched();
    if (fields.every((field) => field().valid())) this.step.set(2);
  }

  protected addMedication(): void {
    // When editing, a new medication starts now: its past doses would be born missed.
    const firstDose = this.id() ? nowLocalInput(this.zone()) : '';
    this.updateMedications((medications) => [...medications, emptyMedication(firstDose)]);
  }

  protected removeMedication(index: number): void {
    this.updateMedications((medications) => medications.filter((_, i) => i !== index));
  }

  protected addTime(index: number, time: string): void {
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return;
    this.updateMedication(index, (medication) => ({
      ...medication,
      fixedTimes: [...new Set([...medication.fixedTimes, time])].sort(),
    }));
  }

  protected removeTime(index: number, time: string): void {
    this.updateMedication(index, (medication) => ({
      ...medication,
      fixedTimes: medication.fixedTimes.filter((t) => t !== time),
    }));
  }

  protected dateTime(at: Date): string {
    return formatDateTime(at, this.zone());
  }

  protected save(): Promise<boolean> {
    return submit(this.treatment, async () => {
      this.error.set(null);
      this.errorDetails.set([]);
      const request = toTreatmentRequest(this.model(), this.zone());
      // The API's own rules, as a last check before sending.
      const parsed = updateTreatmentRequestSchema.safeParse(request);
      if (!parsed.success) {
        this.error.set('Revisa los datos: hay alguno que no es válido.');
        this.errorDetails.set(parsed.error.issues.map((issue) => issue.message));
        return undefined;
      }
      try {
        const id = this.id();
        const saved = id
          ? await this.api.updateTreatment(id, request)
          : await this.api.createTreatment(request);
        this.notices.info(
          id ? 'Cambios guardados. Solo cambiaron las tomas futuras.' : 'Tratamiento creado.',
        );
        await this.router.navigate(['/treatments', saved.id]);
      } catch (error) {
        this.error.set(errorMessage(error));
        this.errorDetails.set(problemDetails(error));
      }
      return undefined;
    });
  }

  private updateMedications(change: (medications: MedicationModel[]) => MedicationModel[]): void {
    this.model.update((model) => ({ ...model, medications: change(model.medications) }));
  }

  private updateMedication(index: number, change: (m: MedicationModel) => MedicationModel): void {
    this.updateMedications((medications) =>
      medications.map((medication, i) => (i === index ? change(medication) : medication)),
    );
  }
}

function problemDetails(error: unknown): string[] {
  if (!(error instanceof HttpErrorResponse)) return [];
  const problem = error.error as Partial<ProblemDetails> | null;
  return (problem?.errors ?? []).map((e) => `${e.path}: ${e.message}`);
}
