import { ChangeDetectionStrategy, Component } from '@angular/core';

@Component({
  selector: 'app-brand',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <header class="flex flex-col items-center gap-3 text-center">
      <img class="size-20 rounded-3xl shadow-lg" src="icons/icon-192.png" alt="" />
      <h1 class="text-3xl font-bold text-brand-900">Meditorio</h1>
      <p class="text-slate-600">Tus tratamientos y un aviso en cada toma.</p>
    </header>
  `,
})
export class Brand {}
