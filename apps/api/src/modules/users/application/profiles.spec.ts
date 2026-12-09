import { beforeEach, describe, expect, it } from 'vitest';
import { FakeClock, InMemoryUsers } from '../../../testing/fakes.js';
import { Profiles } from './profiles.js';

describe('Profiles', () => {
  let users: InMemoryUsers;
  let profiles: Profiles;
  let id: string;

  beforeEach(async () => {
    users = new InMemoryUsers(new FakeClock());
    profiles = new Profiles(users);
    const user = await users.create({
      email: 'ana@example.com',
      name: 'Ana',
      timezone: 'UTC',
      passwordHash: 'x',
    });
    id = user!.id;
  });

  it('returns the signed-in user', async () => {
    await expect(profiles.get(id)).resolves.toMatchObject({ name: 'Ana' });
  });

  it('changes only the fields given', async () => {
    await expect(profiles.update(id, { timezone: 'Europe/Madrid' })).resolves.toMatchObject({
      name: 'Ana',
      timezone: 'Europe/Madrid',
    });
  });

  it('signs out a token whose account is gone', async () => {
    users.rows.clear();
    await expect(profiles.get(id)).rejects.toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });
    await expect(profiles.update(id, { name: 'Bea' })).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
    });
  });
});
