import { DOCUMENT } from '@angular/common';
import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SwUpdate } from '@angular/service-worker';

/** While the app stays in the foreground, how often to ask the server for a new version. */
const CHECK_EVERY_MS = 60 * 60 * 1000;

/**
 * New versions of the PWA (SPEC.md §2.3). The service worker downloads a deploy in the
 * background; the app offers to switch to it and never reloads on its own, so nobody loses a
 * half-filled form. An installed PWA can stay open for days: it checks again each time it
 * comes back to the foreground, and every hour while it stays there.
 */
@Injectable({ providedIn: 'root' })
export class AppUpdates {
  private readonly swUpdate = inject(SwUpdate);
  private readonly document = inject(DOCUMENT);
  /** A new version is downloaded and ready to use. */
  readonly ready = signal(false);

  constructor() {
    if (!this.swUpdate.isEnabled) return;
    const destroyed = inject(DestroyRef);
    this.swUpdate.versionUpdates.pipe(takeUntilDestroyed(destroyed)).subscribe((event) => {
      if (event.type === 'VERSION_READY') this.ready.set(true);
    });
    // The cached files no longer match and cannot be fetched again: only a reload recovers.
    this.swUpdate.unrecoverable
      .pipe(takeUntilDestroyed(destroyed))
      .subscribe(() => this.document.location.reload());

    const check = () => {
      if (this.document.visibilityState === 'visible') void this.check();
    };
    this.document.addEventListener('visibilitychange', check);
    const timer = setInterval(check, CHECK_EVERY_MS);
    destroyed.onDestroy(() => {
      this.document.removeEventListener('visibilitychange', check);
      clearInterval(timer);
    });
  }

  /** Switches to the new version: the page reloads with it. */
  async apply(): Promise<void> {
    try {
      await this.swUpdate.activateUpdate();
    } finally {
      this.document.location.reload();
    }
  }

  dismiss(): void {
    this.ready.set(false);
  }

  private async check(): Promise<void> {
    try {
      await this.swUpdate.checkForUpdate();
    } catch {
      // Offline or the server is busy: the next check tries again.
    }
  }
}
