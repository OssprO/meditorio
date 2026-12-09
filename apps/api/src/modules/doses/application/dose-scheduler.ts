import { Inject, Injectable, Logger } from '@nestjs/common';
import { DoseAction, REMINDER_INTERVAL_MINUTES } from '@meditorio/contracts';
import { CLOCK, type Clock } from '../../../platform/clock/clock.js';
import { PushNotifier } from '../../notifications/application/push-notifier.js';
import { ACTION_TOKENS, type ActionTokens } from '../domain/action-tokens.js';
import { startOfMinute } from '../domain/dose.js';
import {
  actionLinkPath,
  DOSE_DISPATCH_REPOSITORY,
  type DoseDispatchRepository,
  doseNotice,
  type DueDose,
} from '../domain/notices.js';

/**
 * The minute a tick belongs to. Timers can fire a hair early (13:59:59.998) or late
 * (14:00:00.040): both are the 14:00 tick, so doses due at 14:00 go now and the next
 * reminders land on 14:10 sharp.
 */
export function tickMinute(at: Date): Date {
  return startOfMinute(new Date(at.getTime() + 1000));
}

/** Doses claimed per query; a minute with more keeps claiming, up to MAX_BATCHES. */
export const DISPATCH_BATCH = 200;
const MAX_BATCHES = 10;

/**
 * Sends the dose notifications, every minute at second 0 (PLAN.md §2.3–2.4): the first one
 * when a dose is due, then up to 3 reminders 10 minutes apart. Each dose is claimed in the
 * database before sending, so two instances, or a slow minute overlapping the next one,
 * never notify it twice.
 */
@Injectable()
export class DoseScheduler {
  private readonly logger = new Logger(DoseScheduler.name);
  private running = false;

  constructor(
    @Inject(DOSE_DISPATCH_REPOSITORY) private readonly dispatch: DoseDispatchRepository,
    @Inject(ACTION_TOKENS) private readonly tokens: ActionTokens,
    @Inject(PushNotifier) private readonly notifier: PushNotifier,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  /** How many doses it notified. Without VAPID keys it does nothing. */
  async dispatchDue(): Promise<number> {
    if (this.running || !this.notifier.enabled) return 0;
    this.running = true;
    try {
      let notified = 0;
      for (let batch = 0; batch < MAX_BATCHES; batch++) {
        const now = tickMinute(this.clock.now());
        const due = await this.dispatch.claimDue(now, DISPATCH_BATCH);
        await Promise.all(due.map((dose) => this.notify(dose, now)));
        notified += due.length;
        if (due.length < DISPATCH_BATCH) break;
      }
      return notified;
    } finally {
      this.running = false;
    }
  }

  /** One failed dose never stops the others; it was claimed, so its next reminder still comes. */
  private async notify(dose: DueDose, now: Date): Promise<void> {
    try {
      const link = async (action: DoseAction) =>
        actionLinkPath(
          dose.id,
          action,
          await this.tokens.sign(
            { doseId: dose.id, action, userId: dose.userId, version: dose.effectiveAt.getTime() },
            now,
          ),
        );
      const payload = doseNotice(dose, {
        take: await link(DoseAction.TAKE),
        snooze: await link(DoseAction.SNOOZE),
      });
      const devices = await this.notifier.notify(dose.userId, payload, {
        // Useless once the next reminder is due.
        ttlSeconds: REMINDER_INTERVAL_MINUTES * 60,
        urgency: 'high',
        topic: dose.id.replaceAll('-', ''),
      });
      // How late the push service got it: from the dose's time (or this reminder's minute) to
      // now. The acceptance test on the phone reads it (docs/acceptance.md). No clinical data.
      const due = dose.first ? dose.effectiveAt : now;
      this.logger.log(
        {
          doseId: dose.id,
          first: dose.first,
          devices,
          delayMs: this.clock.now().getTime() - due.getTime(),
        },
        'Dose notification sent',
      );
    } catch (error) {
      this.logger.error({ err: error, doseId: dose.id }, 'Dose notification failed');
    }
  }
}
