import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/** What a Signal Forms field gives: enough to show its errors. */
export type FieldLike = () => {
  touched(): boolean;
  errors(): readonly { message?: string }[];
};

/** A field's errors, once the user has left it (or tried to submit). */
@Component({
  selector: 'app-field-errors',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (messages().length) {
      <p class="mt-1 text-sm text-red-700" [id]="id()">{{ messages()[0] }}</p>
    }
  `,
})
export class FieldErrors {
  readonly field = input.required<FieldLike>();
  /** For `aria-describedby` on the input. */
  readonly id = input<string>();

  protected readonly messages = computed(() => {
    const state = this.field()();
    if (!state.touched()) return [];
    return state.errors().map((error) => error.message ?? 'Revisa este dato.');
  });
}
