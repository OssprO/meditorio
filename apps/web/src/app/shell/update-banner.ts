import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { AppUpdates } from '../core/updates/app-updates';

/** Offers the version the service worker has downloaded. */
@Component({
  selector: 'app-update-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (updates.ready()) {
      <div
        class="fixed inset-x-0 top-0 z-50 bg-brand-800 pt-[env(safe-area-inset-top)] text-white shadow-lg"
        role="status"
      >
        <div class="mx-auto flex max-w-md items-center gap-2 px-4 py-2">
          <p class="flex-1 text-sm">Hay una versión nueva de Meditorio.</p>
          <button
            class="inline-flex min-h-12 items-center rounded-xl px-3 text-sm text-white/80"
            type="button"
            (click)="updates.dismiss()"
          >
            Luego
          </button>
          <button
            class="inline-flex min-h-12 items-center rounded-xl bg-white px-4 text-sm font-semibold text-brand-800"
            type="button"
            (click)="updates.apply()"
          >
            Actualizar
          </button>
        </div>
      </div>
    }
  `,
})
export class UpdateBanner {
  protected readonly updates = inject(AppUpdates);
}
