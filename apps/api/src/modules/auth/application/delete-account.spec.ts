import { beforeEach, describe, expect, it } from 'vitest';
import { FakeClock, FakeHasher, InMemoryUsers } from '../../../testing/fakes.js';
import { DeleteAccount } from './delete-account.js';

describe('DeleteAccount', () => {
  let users: InMemoryUsers;
  let deleteAccount: DeleteAccount;
  let userId: string;

  beforeEach(async () => {
    users = new InMemoryUsers(new FakeClock());
    deleteAccount = new DeleteAccount(users, new FakeHasher());
    const created = await users.create({
      email: 'ana@example.com',
      name: 'Ana',
      timezone: 'UTC',
      passwordHash: 'hashed:correct horse',
    });
    userId = created!.id;
  });

  it('deletes the account with the right password', async () => {
    await deleteAccount.execute(userId, 'correct horse');
    expect(users.rows.size).toBe(0);
  });

  it('keeps it with a wrong password, with a 403 that does not end the session', async () => {
    await expect(deleteAccount.execute(userId, 'wrong')).rejects.toMatchObject({
      status: 403,
      code: 'WRONG_PASSWORD',
    });
    expect(users.rows.size).toBe(1);
  });

  it('treats an account that is already gone as signed out', async () => {
    await expect(deleteAccount.execute('nobody', 'x')).rejects.toMatchObject({ status: 401 });
  });
});
