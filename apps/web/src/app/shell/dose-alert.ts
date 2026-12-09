import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { DoseAction } from '@meditorio/contracts';
import { ringDoseAlert } from '../core/alert-sound';
import { Api } from '../core/api/api';
import { errorMessage } from '../core/api/errors';
import { PushNotifications } from '../core/push/push-notifications';
import { Notices } from '../ui/notice';

/**
 * A dose notification that arrives while the app is open: the tray notification may go
 * unnoticed, so the app shows it too, with a vibration and a tone.
 */
@Component({
  selector: 'app-dose-alert',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (push.incoming(); as notice) {
      <div
        class="fixed inset-0 z-40 flex items-end justify-center bg-slate-900/50 p-4 sm:items-center"
      >
        <section
          class="w-full max-w-md space-y-4 rounded-3xl bg-white p-6 shadow-xl"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="dose-alert-title"
          aria-describedby="dose-alert-body"
        >
          <h2 id="dose-alert-title" class="text-xl font-bold text-brand-900">
            {{ notice.title }}
          </h2>
          <p id="dose-alert-body" class="text-lg text-slate-700">{{ notice.body }}</p>
          <div class="grid gap-3">
            <button
              class="btn-primary"
              type="button"
              [disabled]="busy()"
              (click)="act(notice.data.doseId, take)"
            >
              Tomada
            </button>
            <button
              class="btn-secondary"
              type="button"
              [disabled]="busy()"
              (click)="act(notice.data.doseId, snooze)"
            >
              Posponer 10 min
            </button>
            <button class="btn-ghost" type="button" (click)="open(notice.data.url)">
              Ver en Hoy
            </button>
          </div>
        </section>
      </div>
    }
  `,
})
export class DoseAlert {
  protected readonly push = inject(PushNotifications);
  private readonly api = inject(Api);
  private readonly notices = inject(Notices);
  private readonly router = inject(Router);

  protected readonly take = DoseAction.TAKE;
  protected readonly snooze = DoseAction.SNOOZE;
  protected readonly busy = signal(false);

  constructor() {
    effect(() => {
      if (this.push.incoming()) ringDoseAlert();
    });
  }

  protected async act(doseId: string | undefined, action: DoseAction): Promise<void> {
    if (!doseId) return;
    this.busy.set(true);
    try {
      await this.api.actOnDose(doseId, action);
      this.notices.info(
        action === DoseAction.TAKE ? 'Toma registrada.' : 'Te avisamos en 10 minutos.',
      );
      void this.push.closeShown(doseId);
      this.push.dismissIncoming();
      this.push.outsideChanges.update((count) => count + 1);
    } catch (error) {
      this.notices.error(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected open(url: string): void {
    this.push.dismissIncoming();
    void this.router.navigateByUrl(url);
  }
}
