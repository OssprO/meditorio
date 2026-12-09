import type { DoseAction } from '@meditorio/contracts';

/** What a notification button's signed link allows (PLAN.md §2.1). */
export interface ActionClaims {
  readonly doseId: string;
  readonly action: DoseAction;
  readonly userId: string;
  /**
   * The dose's `effectiveAt` (ms) when the link was made. A snooze moves it, so the buttons of
   * an older notification stop working.
   */
  readonly version: number;
}

export interface ActionTokens {
  /** Valid for 24 hours. */
  sign(claims: ActionClaims, now: Date): Promise<string>;
  /** Null when forged, expired or not an action token. */
  verify(token: string, now: Date): Promise<ActionClaims | null>;
}

export const ACTION_TOKENS = Symbol('ActionTokens');
