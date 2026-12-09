import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import {
  DoseAction,
  type DoseDto,
  DoseStatus,
  OPEN_DOSE_STATUSES,
  SNOOZE_MINUTES,
  type TodayDosesResponse,
} from '@meditorio/contracts';
import { firstValueFrom } from 'rxjs';
import { Api } from '../core/api/api';
import { errorMessage, problemCode } from '../core/api/errors';
import { startOfMinute } from '../core/time';

/** A dose as the user just left it, ahead of (or until) the server's next answer. */
interface Patch {
  readonly dose: DoseDto;
  /** The load counter when the server confirmed it; null while the request is in flight. */
  readonly confirmedAt: number | null;
}

export interface TodayView {
  readonly date: string;
  readonly timezone: string;
  readonly dueNow: DoseDto[];
  readonly upcoming: DoseDto[];
  /** Every dose of the day, by time: the timeline. */
  readonly timeline: DoseDto[];
}

const isOpen = (dose: DoseDto): boolean => OPEN_DOSE_STATUSES.includes(dose.status);
const byEffectiveAt = (a: DoseDto, b: DoseDto): number =>
  Date.parse(a.effectiveAt) - Date.parse(b.effectiveAt);
const byScheduledAt = (a: DoseDto, b: DoseDto): number =>
  Date.parse(a.scheduledAt) - Date.parse(b.scheduledAt);

/** What the user's action makes of a dose, before the server says so. */
export function optimisticDose(dose: DoseDto, action: DoseAction, now: Date): DoseDto {
  switch (action) {
    case DoseAction.TAKE:
      return { ...dose, status: DoseStatus.TAKEN, resolvedAt: now.toISOString() };
    case DoseAction.SKIP:
      return { ...dose, status: DoseStatus.SKIPPED, resolvedAt: now.toISOString() };
    case DoseAction.SNOOZE:
      return {
        ...dose,
        status: DoseStatus.SNOOZED,
        snoozeCount: dose.snoozeCount + 1,
        effectiveAt: new Date(startOfMinute(now).getTime() + SNOOZE_MINUTES * 60_000).toISOString(),
      };
  }
}

/**
 * «Hoy»: the day's doses from `GET /api/doses/today`, regrouped as time passes, with the
 * user's taps applied at once (optimistic) and undone if the API refuses them.
 *
 * A patch stays until a load that started after the server confirmed it comes back, so an
 * older answer in flight never brings a taken dose back.
 */
@Injectable()
export class TodayStore {
  private readonly http = inject(HttpClient);
  private readonly api = inject(Api);

  private loads = 0;
  private readonly response = signal<TodayDosesResponse | null>(null);
  private readonly patches = signal<ReadonlyMap<string, Patch>>(new Map());

  readonly now = signal(new Date());
  readonly loading = signal(false);
  /** The last load failed (and there is nothing to show). */
  readonly loadError = signal<string | null>(null);
  /** Doses with a request in flight. */
  readonly busy = computed(
    () =>
      new Set(
        [...this.patches().values()]
          .filter((patch) => patch.confirmedAt === null)
          .map((patch) => patch.dose.id),
      ),
  );

  readonly view = computed<TodayView | null>(() => {
    const response = this.response();
    if (!response) return null;
    const patches = this.patches();
    const now = this.now().getTime();
    const doses = [...response.dueNow, ...response.upcoming, ...response.completed].map(
      (dose) => patches.get(dose.id)?.dose ?? dose,
    );
    const open = doses.filter(isOpen);
    return {
      date: response.date,
      timezone: response.timezone,
      dueNow: open.filter((dose) => Date.parse(dose.effectiveAt) <= now).sort(byEffectiveAt),
      upcoming: open.filter((dose) => Date.parse(dose.effectiveAt) > now).sort(byEffectiveAt),
      timeline: [...doses].sort(byScheduledAt),
    };
  });

  async load(): Promise<void> {
    const load = ++this.loads;
    this.loading.set(true);
    try {
      const response = await firstValueFrom(this.http.get<TodayDosesResponse>('/api/doses/today'));
      if (load !== this.loads) return;
      this.response.set(response);
      this.loadError.set(null);
      this.now.set(new Date());
      this.patches.update((patches) => {
        const kept = [...patches].filter(
          ([, patch]) => patch.confirmedAt === null || patch.confirmedAt >= load,
        );
        return new Map(kept);
      });
    } catch (error) {
      if (load === this.loads) this.loadError.set(errorMessage(error));
    } finally {
      if (load === this.loads) this.loading.set(false);
    }
  }

  /**
   * Applies the action at once, then asks the API. Returns the error message if it refused
   * (the dose goes back as it was), or null.
   */
  async act(dose: DoseDto, action: DoseAction): Promise<string | null> {
    if (this.busy().has(dose.id)) return null;
    this.setPatch(dose.id, { dose: optimisticDose(dose, action, new Date()), confirmedAt: null });
    try {
      const confirmed = await this.api.actOnDose(dose.id, action);
      this.setPatch(dose.id, { dose: confirmed, confirmedAt: this.loads });
      void this.load();
      return null;
    } catch (error) {
      this.patches.update((patches) => {
        const next = new Map(patches);
        next.delete(dose.id);
        return next;
      });
      // Someone else (a notification button, another device) got there first: show the truth.
      if (problemCode(error) !== null) void this.load();
      return errorMessage(error);
    }
  }

  private setPatch(id: string, patch: Patch): void {
    this.patches.update((patches) => new Map(patches).set(id, patch));
  }
}
