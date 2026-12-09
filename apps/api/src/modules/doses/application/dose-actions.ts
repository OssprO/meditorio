import { Inject, Injectable } from '@nestjs/common';
import type { DoseAction } from '@meditorio/contracts';
import { CLOCK, type Clock } from '../../../platform/clock/clock.js';
import { ConflictError, NotFoundError, UnauthenticatedError } from '../../../shared/errors.js';
import { ACTION_TOKENS, type ActionTokens } from '../domain/action-tokens.js';
import {
  decide,
  DOSE_REPOSITORY,
  type Dose,
  type DoseRepository,
  isDoneBy,
} from '../domain/dose.js';

/** Another action changed the dose in between this many times in a row: give up. */
const MAX_ATTEMPTS = 3;

/** Take, snooze and skip: from the app, or from a notification's buttons. */
@Injectable()
export class DoseActions {
  constructor(
    @Inject(DOSE_REPOSITORY) private readonly doses: DoseRepository,
    @Inject(ACTION_TOKENS) private readonly tokens: ActionTokens,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** Returns the dose as it is afterwards. */
  async act(userId: string, doseId: string, action: DoseAction): Promise<Dose> {
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      const dose = await this.find(userId, doseId);
      const change = decide(dose, action, this.clock.now());
      if (!change) return dose;
      if (await this.doses.apply(dose.id, dose, change)) return this.find(userId, doseId);
    }
    throw new ConflictError('DOSE_BUSY', 'The dose kept changing; try again');
  }

  /**
   * A notification button: a GET with no session, authorized by its signed link. Repeating
   * it is harmless, and a link older than the dose's last snooze is refused.
   */
  async actBySignedLink(doseId: string, action: DoseAction, token: string): Promise<void> {
    const claims = await this.tokens.verify(token, this.clock.now());
    if (!claims || claims.doseId !== doseId || claims.action !== action) {
      throw new UnauthenticatedError('INVALID_ACTION_LINK', 'The link is invalid or expired');
    }
    const dose = await this.find(claims.userId, doseId);
    if (isDoneBy(dose.status, action)) return;
    if (dose.effectiveAt.getTime() !== claims.version) {
      throw new ConflictError('STALE_ACTION_LINK', 'The dose changed after this notification');
    }
    await this.act(claims.userId, doseId, action);
  }

  private async find(userId: string, doseId: string): Promise<Dose> {
    const dose = await this.doses.findOwned(userId, doseId);
    if (!dose) throw new NotFoundError('DOSE_NOT_FOUND', 'No such dose');
    return dose;
  }
}
