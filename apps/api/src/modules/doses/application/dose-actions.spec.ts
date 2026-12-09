import { DoseAction, DoseStatus } from '@meditorio/contracts';
import { beforeEach, describe, expect, it } from 'vitest';
import { FakeActionTokens, FakeClock, InMemoryDoses } from '../../../testing/fakes.js';
import { DoseActions } from './dose-actions.js';

describe('DoseActions', () => {
  const scheduledAt = new Date('2026-12-08T14:00:00Z');
  let clock: FakeClock;
  let doses: InMemoryDoses;
  let tokens: FakeActionTokens;
  let actions: DoseActions;
  let doseId: string;

  beforeEach(() => {
    clock = new FakeClock(new Date('2026-12-08T14:03:00Z'));
    doses = new InMemoryDoses();
    tokens = new FakeActionTokens();
    actions = new DoseActions(doses, tokens, clock);
    doseId = doses.add('u1', { scheduledAt }).id;
  });

  describe('from the app', () => {
    it('applies the action and returns the dose as it is now', async () => {
      await expect(actions.act('u1', doseId, DoseAction.SNOOZE)).resolves.toMatchObject({
        status: DoseStatus.SNOOZED,
        effectiveAt: new Date('2026-12-08T14:13:00Z'),
        scheduledAt,
        snoozeCount: 1,
      });
      await expect(actions.act('u1', doseId, DoseAction.TAKE)).resolves.toMatchObject({
        status: DoseStatus.TAKEN,
        resolvedAt: clock.now(),
      });
      // Again: nothing changes.
      await expect(actions.act('u1', doseId, DoseAction.TAKE)).resolves.toMatchObject({
        status: DoseStatus.TAKEN,
      });
    });

    it("hides other users' doses", async () => {
      await expect(actions.act('u2', doseId, DoseAction.TAKE)).rejects.toMatchObject({
        code: 'DOSE_NOT_FOUND',
        status: 404,
      });
    });

    it('decides again when another request changed the dose first', async () => {
      doses.racesToLose = 2;
      await expect(actions.act('u1', doseId, DoseAction.TAKE)).resolves.toMatchObject({
        status: DoseStatus.TAKEN,
      });
      doses.racesToLose = 3;
      await expect(actions.act('u1', doseId, DoseAction.SKIP)).rejects.toMatchObject({
        status: 409,
      });
    });
  });

  describe('from a notification button', () => {
    const link = (action: DoseAction, overrides: object = {}) =>
      tokens.sign({
        doseId,
        action,
        userId: 'u1',
        version: scheduledAt.getTime(),
        ...overrides,
      });

    it('applies the action the link was signed for', async () => {
      await actions.actBySignedLink(doseId, DoseAction.TAKE, await link(DoseAction.TAKE));
      expect(doses.rows.get(doseId)).toMatchObject({ status: DoseStatus.TAKEN });
      // The service worker may repeat the request: harmless.
      await actions.actBySignedLink(doseId, DoseAction.TAKE, await link(DoseAction.TAKE));
    });

    it('refuses forged links and links for another dose or action', async () => {
      const invalid = { code: 'INVALID_ACTION_LINK', status: 401 };
      await expect(
        actions.actBySignedLink(doseId, DoseAction.TAKE, 'forged'),
      ).rejects.toMatchObject(invalid);
      await expect(
        actions.actBySignedLink(doseId, DoseAction.TAKE, await link(DoseAction.SNOOZE)),
      ).rejects.toMatchObject(invalid);
      await expect(
        actions.actBySignedLink(
          doseId,
          DoseAction.TAKE,
          await link(DoseAction.TAKE, { doseId: 'x' }),
        ),
      ).rejects.toMatchObject(invalid);
    });

    it('refuses the buttons of a notification older than the last snooze', async () => {
      const stale = await link(DoseAction.SNOOZE);
      await actions.act('u1', doseId, DoseAction.SNOOZE);
      clock.advance(10 * 60_000);
      await expect(actions.actBySignedLink(doseId, DoseAction.SNOOZE, stale)).rejects.toMatchObject(
        { code: 'STALE_ACTION_LINK', status: 409 },
      );
      expect(doses.rows.get(doseId)).toMatchObject({ snoozeCount: 1 });
    });
  });
});
