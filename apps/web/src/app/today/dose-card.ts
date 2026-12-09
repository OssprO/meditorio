import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import {
  DoseAction,
  type DoseDto,
  DoseStatus,
  LATE_NOTIFICATION_MINUTES,
} from '@meditorio/contracts';
import { formatDateTime, formatTime, localDate } from '../core/time';

/** One open dose with its buttons. Snooze only when it is already due (the API's rule). */
@Component({
  selector: 'app-dose-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <article
      class="card space-y-3 transition"
      [class.ring-4]="highlighted()"
      [class.ring-brand-500]="highlighted()"
      [attr.aria-label]="dose().medicationName + ', ' + time()"
    >
      <div class="flex items-start justify-between gap-3">
        <div>
          <h3 class="text-lg font-semibold">{{ dose().medicationName }}</h3>
          <p class="text-slate-700">{{ dose().dosage }}</p>
          <p class="text-sm text-slate-500">{{ dose().diagnosisName }}</p>
          @if (dose().instructions; as instructions) {
            <p class="mt-1 text-sm text-slate-600">{{ instructions }}</p>
          }
        </div>
        <div class="text-right">
          <p class="text-2xl font-bold tabular-nums" [class.text-red-700]="late()">{{ time() }}</p>
          @if (snoozed()) {
            <p class="text-xs text-slate-500">pospuesta · era {{ scheduled() }}</p>
          } @else if (late()) {
            <p class="text-xs font-semibold text-red-700">atrasada</p>
          }
        </div>
      </div>
      <div class="grid gap-2" [class]="due() ? 'grid-cols-3' : 'grid-cols-2'">
        <button class="btn-primary" type="button" [disabled]="busy()" (click)="act.emit(take)">
          Tomada
        </button>
        @if (due()) {
          <button
            class="btn-secondary"
            type="button"
            [disabled]="busy()"
            (click)="act.emit(snooze)"
          >
            +10 min
          </button>
        }
        <button class="btn-ghost" type="button" [disabled]="busy()" (click)="act.emit(skip)">
          Omitir
        </button>
      </div>
    </article>
  `,
})
export class DoseCard {
  readonly dose = input.required<DoseDto>();
  readonly timezone = input.required<string>();
  readonly now = input.required<Date>();
  readonly busy = input(false);
  readonly highlighted = input(false);
  readonly act = output<DoseAction>();

  protected readonly take = DoseAction.TAKE;
  protected readonly snooze = DoseAction.SNOOZE;
  protected readonly skip = DoseAction.SKIP;

  protected readonly due = computed(
    () => Date.parse(this.dose().effectiveAt) <= this.now().getTime(),
  );
  protected readonly late = computed(
    () =>
      this.dose().status !== DoseStatus.SNOOZED &&
      this.now().getTime() - Date.parse(this.dose().effectiveAt) >
        LATE_NOTIFICATION_MINUTES * 60_000,
  );
  protected readonly snoozed = computed(() => this.dose().status === DoseStatus.SNOOZED);
  /** Yesterday's doses still open say so. */
  protected readonly time = computed(() => {
    const { effectiveAt } = this.dose();
    const zone = this.timezone();
    return localDate(effectiveAt, zone) === localDate(this.now(), zone)
      ? formatTime(effectiveAt, zone)
      : formatDateTime(effectiveAt, zone);
  });
  protected readonly scheduled = computed(() =>
    formatTime(this.dose().scheduledAt, this.timezone()),
  );
}
