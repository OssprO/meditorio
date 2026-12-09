import { Injectable, signal } from '@angular/core';

export interface Notice {
  readonly id: number;
  readonly text: string;
  readonly tone: 'info' | 'error';
}

/** Short messages at the bottom of the screen («Toma registrada», errors). */
@Injectable({ providedIn: 'root' })
export class Notices {
  private next = 1;
  readonly current = signal<Notice | null>(null);

  info(text: string): void {
    this.show(text, 'info');
  }

  error(text: string): void {
    this.show(text, 'error');
  }

  dismiss(): void {
    this.current.set(null);
  }

  private show(text: string, tone: Notice['tone']): void {
    const notice = { id: this.next++, text, tone };
    this.current.set(notice);
    setTimeout(() => {
      if (this.current()?.id === notice.id) this.current.set(null);
    }, 5000);
  }
}
