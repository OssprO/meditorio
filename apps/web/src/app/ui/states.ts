import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

/** While a page loads. */
@Component({
  selector: 'app-loading',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <p class="flex items-center justify-center gap-3 py-10 text-slate-500" role="status">
      <span
        class="size-5 animate-spin rounded-full border-2 border-brand-600 border-t-transparent"
        aria-hidden="true"
      ></span>
      {{ label() }}
    </p>
  `,
})
export class Loading {
  readonly label = input('Cargando…');
}

/** A failure the user can retry. */
@Component({
  selector: 'app-error-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="space-y-3 rounded-2xl bg-red-50 p-4 text-red-900" role="alert">
      <p>{{ message() }}</p>
      <button class="btn-secondary w-full" type="button" (click)="retry.emit()">Reintentar</button>
    </div>
  `,
})
export class ErrorPanel {
  readonly message = input.required<string>();
  readonly retry = output();
}

/** A bar from 0 to 100. */
@Component({
  selector: 'app-progress-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div
      class="h-3 w-full overflow-hidden rounded-full bg-slate-200"
      role="progressbar"
      aria-valuemin="0"
      aria-valuemax="100"
      [attr.aria-valuenow]="percent()"
      [attr.aria-label]="label()"
    >
      <div class="h-full rounded-full bg-brand-600" [style.width.%]="percent()"></div>
    </div>
  `,
})
export class ProgressBar {
  readonly percent = input.required<number>();
  readonly label = input('Progreso');
}
