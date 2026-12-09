import { describe, expect, it } from 'vitest';
import { FakeClock, FakeDispatch } from '../../../testing/fakes.js';
import { DoseMaintenance } from './dose-maintenance.js';

describe('DoseMaintenance', () => {
  it('marks forgotten doses missed, then completes finished treatments', async () => {
    const dispatch = new FakeDispatch();
    dispatch.missed = 2;
    dispatch.completed = 1;
    await expect(new DoseMaintenance(dispatch, new FakeClock()).run()).resolves.toEqual({
      missed: 2,
      completed: 1,
    });
  });
});
