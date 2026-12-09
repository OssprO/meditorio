import { describe, expect, it } from 'vitest';
import { RefreshToken, REFRESH_REUSE_GRACE_MS } from './refresh-token.js';

const now = new Date('2026-12-08T12:00:00Z');
const later = (ms: number) => new Date(now.getTime() + ms);
const DAY = 86_400_000;

function issued() {
  return RefreshToken.issue({ id: 't1', tokenHash: 'h1' }, { id: 'f1', userId: 'u1' }, now);
}

describe('RefreshToken', () => {
  it('lasts 30 days from its issue', () => {
    const token = issued();
    expect(token.expiresAt).toEqual(later(30 * DAY));
    expect(token.stateAt(later(30 * DAY - 1))).toBe('ACTIVE');
    expect(token.stateAt(later(30 * DAY))).toBe('EXPIRED');
  });

  it('rotates into a successor of the same family', () => {
    const { rotated, next } = issued().rotate({ id: 't2', tokenHash: 'h2' }, later(1000));
    expect(rotated.stateAt(later(1000))).toBe('ROTATED');
    expect(rotated.replacedById).toBe('t2');
    expect(next).toMatchObject({ id: 't2', familyId: 'f1', userId: 'u1', tokenHash: 'h2' });
    // The successor's 30 days start at the rotation.
    expect(next.expiresAt).toEqual(later(1000 + 30 * DAY));
  });

  it('cannot rotate twice', () => {
    const { rotated } = issued().rotate({ id: 't2', tokenHash: 'h2' }, now);
    expect(() => rotated.rotate({ id: 't3', tokenHash: 'h3' }, now)).toThrow(
      expect.objectContaining({ code: 'REFRESH_TOKEN_NOT_ACTIVE' }),
    );
  });

  it('puts revocation above rotation', () => {
    const { rotated } = issued().rotate({ id: 't2', tokenHash: 'h2' }, now);
    const revoked = RefreshToken.restore({
      id: rotated.id,
      familyId: rotated.familyId,
      userId: rotated.userId,
      tokenHash: rotated.tokenHash,
      expiresAt: rotated.expiresAt,
      rotatedAt: rotated.rotatedAt,
      replacedById: rotated.replacedById,
      revokedAt: now,
    });
    expect(revoked.stateAt(now)).toBe('REVOKED');
    expect(revoked.revokedAt).toEqual(now);
    expect(revoked.isForgivableAt(now)).toBe(false);
  });

  it('is forgivable only shortly after its rotation', () => {
    const token = issued();
    expect(token.isForgivableAt(now)).toBe(false);
    const { rotated } = token.rotate({ id: 't2', tokenHash: 'h2' }, now);
    expect(rotated.isForgivableAt(later(REFRESH_REUSE_GRACE_MS - 1))).toBe(true);
    expect(rotated.isForgivableAt(later(REFRESH_REUSE_GRACE_MS))).toBe(false);
  });
});
