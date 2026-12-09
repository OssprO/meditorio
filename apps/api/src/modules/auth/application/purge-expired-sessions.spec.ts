import { describe, expect, it } from 'vitest';
import { FakeClock, InMemoryRefreshTokens } from '../../../testing/fakes.js';
import { RefreshToken } from '../domain/refresh-token.js';
import { PurgeExpiredSessions } from './purge-expired-sessions.js';

describe('PurgeExpiredSessions', () => {
  it('deletes only the refresh tokens already expired', async () => {
    const clock = new FakeClock();
    const tokens = new InMemoryRefreshTokens();
    const family = { id: 'f1', userId: 'u1' };
    const old = RefreshToken.issue({ id: 'old', tokenHash: 'h-old' }, family, clock.now());
    await tokens.add(old);
    clock.advance(31 * 24 * 3_600_000);
    const fresh = RefreshToken.issue({ id: 'new', tokenHash: 'h-new' }, family, clock.now());
    await tokens.add(fresh);

    await expect(new PurgeExpiredSessions(tokens, clock).run()).resolves.toBe(1);
    await expect(tokens.findById(old.id)).resolves.toBeNull();
    await expect(tokens.findById(fresh.id)).resolves.not.toBeNull();
  });
});
