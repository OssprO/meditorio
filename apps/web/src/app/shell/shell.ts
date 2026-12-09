import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Notices } from '../ui/notice';
import { DoseAlert } from './dose-alert';

/** The signed-in app: the page, a bottom bar to move between sections, and the alerts. */
@Component({
  selector: 'app-shell',
  imports: [RouterOutlet, RouterLink, RouterLinkActive, DoseAlert],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="mx-auto flex min-h-dvh max-w-md flex-col">
      <main class="flex-1 px-4 pt-6 pb-28">
        <router-outlet />
      </main>

      <nav
        class="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
        aria-label="Secciones"
      >
        <ul class="mx-auto grid max-w-md grid-cols-3">
          @for (link of links; track link.path) {
            <li>
              <a
                class="flex min-h-16 flex-col items-center justify-center gap-1 text-sm text-slate-500"
                [routerLink]="link.path"
                routerLinkActive="font-semibold !text-brand-800"
                ariaCurrentWhenActive="page"
              >
                <svg
                  class="size-6"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="2"
                  stroke-linecap="round"
                  stroke-linejoin="round"
                  aria-hidden="true"
                >
                  <path [attr.d]="link.icon" />
                </svg>
                {{ link.label }}
              </a>
            </li>
          }
        </ul>
      </nav>

      @if (notices.current(); as notice) {
        <div
          class="fixed inset-x-4 bottom-24 z-50 mx-auto max-w-md rounded-2xl p-4 shadow-lg"
          [class]="notice.tone === 'error' ? 'bg-red-700 text-white' : 'bg-slate-900 text-white'"
          role="status"
          aria-live="polite"
        >
          <button class="w-full text-left" type="button" (click)="notices.dismiss()">
            {{ notice.text }}
          </button>
        </div>
      }

      <app-dose-alert />
    </div>
  `,
})
export class Shell {
  protected readonly notices = inject(Notices);
  protected readonly links = [
    { path: '/today', label: 'Hoy', icon: 'M12 7v5l3 2 M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Z' },
    {
      path: '/treatments',
      label: 'Tratamientos',
      icon: 'm10.5 20.5-7-7a4.95 4.95 0 0 1 7-7l7 7a4.95 4.95 0 0 1-7 7Z M8.5 8.5l7 7',
    },
    {
      path: '/profile',
      label: 'Perfil',
      icon: 'M20 21a8 8 0 0 0-16 0 M12 13a5 5 0 1 0 0-10 5 5 0 0 0 0 10Z',
    },
  ];
}
