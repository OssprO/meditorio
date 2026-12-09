import { DoseStatus } from '@meditorio/contracts';
import { describe, expect, it } from 'vitest';
import { FakeClock, InMemoryDoses, InMemoryUsers } from '../../../testing/fakes.js';
import { Profiles } from '../../users/application/profiles.js';
import { TodayDoses } from './today-doses.js';

describe('TodayDoses', () => {
  it('groups the local day and what is still open from the last 12 hours', async () => {
    const clock = new FakeClock(new Date('2026-12-08T15:00:00Z')); // 09:00 in Mexico City
    const users = new InMemoryUsers(clock);
    const user = (await users.create({
      email: 'ana@example.com',
      name: 'Ana',
      timezone: 'America/Mexico_City',
      passwordHash: 'x',
    }))!;
    const doses = new InMemoryDoses();
    const lastNight = doses.add(user.id, { scheduledAt: new Date('2026-12-08T05:00:00Z') });
    doses.add(user.id, { scheduledAt: new Date('2026-12-07T20:00:00Z') }); // 19 h ago
    doses.add(user.id, {
      scheduledAt: new Date('2026-12-08T04:00:00Z'),
      status: DoseStatus.TAKEN,
    });
    const tonight = doses.add(user.id, { scheduledAt: new Date('2026-12-09T03:00:00Z') });
    doses.add(user.id, { scheduledAt: new Date('2026-12-09T07:00:00Z') }); // tomorrow
    doses.add('someone-else', { scheduledAt: new Date('2026-12-08T15:00:00Z') });

    const today = await new TodayDoses(doses, new Profiles(users), clock).get(user.id);
    expect(today).toMatchObject({
      day: { date: '2026-12-08' },
      timeZone: 'America/Mexico_City',
      dueNow: [lastNight],
      upcoming: [tonight],
      completed: [],
    });
  });
});
