import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed } from '@angular/core';
import type { HealthResponse } from '@meditorio/contracts';
import { PushLab } from '../push-lab/push-lab';

/** Temporary home (Hitos 1 and 3): the API's version and the push lab. Hito 4 replaces it. */
@Component({
  selector: 'app-home',
  imports: [PushLab],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-6 p-6">
      <div class="flex size-20 items-center justify-center rounded-3xl bg-brand-700 shadow-lg">
        <span class="text-4xl font-bold text-white" aria-hidden="true">M</span>
      </div>
      <h1 class="text-3xl font-bold text-brand-900">Meditorio</h1>
      <p class="text-center text-slate-600">Tus tratamientos y un aviso en cada toma.</p>
      <p class="rounded-full bg-white px-4 py-2 text-sm text-slate-600 shadow-sm" role="status">
        @if (health.isLoading()) {
          Conectando…
        } @else if (version(); as v) {
          Servidor en línea · versión {{ v }}
        } @else {
          Sin conexión con el servidor
        }
      </p>
      <app-push-lab />
    </main>
  `,
})
export class Home {
  protected readonly health = httpResource<HealthResponse>(() => '/api/health');
  protected readonly version = computed(() =>
    this.health.hasValue() ? this.health.value().version : null,
  );
}
