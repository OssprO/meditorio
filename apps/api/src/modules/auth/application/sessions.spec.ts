import { beforeEach, describe, expect, it } from 'vitest';
import {
  FakeAccessTokens,
  FakeClock,
  FakeHasher,
  FakeSecrets,
  InMemoryRefreshTokens,
  InMemoryUsers,
} from '../../../testing/fakes.js';
import { REFRESH_REUSE_GRACE_MS } from '../domain/refresh-token.js';
import { RefreshSession } from './refresh-session.js';
import { Register } from './register.js';
import { SessionIssuer } from './session-issuer.js';
import { SignIn } from './sign-in.js';
import { SignOut } from './sign-out.js';

const ana = { email: 'ana@example.com', name: 'Ana', password: 'correct horse', timezone: 'UTC' };

describe('sessions', () => {
  let clock: FakeClock;
  let users: InMemoryUsers;
  let tokens: InMemoryRefreshTokens;
  let hasher: FakeHasher;
  let register: Register;
  let signIn: SignIn;
  let refresh: RefreshSession;
  let signOut: SignOut;

  beforeEach(() => {
    clock = new FakeClock();
    users = new InMemoryUsers(clock);
    tokens = new InMemoryRefreshTokens();
    hasher = new FakeHasher();
    const secrets = new FakeSecrets();
    const issuer = new SessionIssuer(new FakeAccessTokens(clock), secrets, tokens, clock);
    register = new Register(users, hasher, issuer);
    signIn = new SignIn(users, hasher, issuer);
    refresh = new RefreshSession(tokens, users, secrets, clock, issuer);
    signOut = new SignOut(tokens, secrets, clock);
  });

  const familyOf = (token: string) =>
    [...tokens.rows.values()].find((t) => t.tokenHash === `h(${token})`)?.familyId;

  describe('Register', () => {
    it('creates the account with a hashed password and signs it in', async () => {
      const session = await register.execute(ana);
      expect(session.user).toMatchObject({
        email: ana.email,
        passwordHash: 'hashed:correct horse',
      });
      expect(session.accessToken.token).toBe(`access:${session.user.id}`);
      expect(session.refreshToken.token).toBe('r1');
      expect(tokens.rows.size).toBe(1);
    });

    it('rejects an email already registered', async () => {
      await register.execute(ana);
      await expect(register.execute({ ...ana, name: 'Other' })).rejects.toMatchObject({
        code: 'EMAIL_TAKEN',
        status: 409,
      });
    });
  });

  describe('SignIn', () => {
    beforeEach(() => register.execute(ana));

    it('starts a new session family for each sign-in', async () => {
      const session = await signIn.execute({ email: ana.email, password: ana.password });
      expect(session.refreshToken.token).toBe('r2');
      expect(familyOf('r2')).not.toBe(familyOf('r1'));
    });

    it('rejects a wrong password', async () => {
      await expect(signIn.execute({ email: ana.email, password: 'wrong' })).rejects.toMatchObject({
        code: 'INVALID_CREDENTIALS',
        status: 401,
      });
    });

    it('rejects an unknown email the same way, after checking a password all the same', async () => {
      await expect(
        signIn.execute({ email: 'nobody@example.com', password: ana.password }),
      ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
      expect(hasher.verified).toEqual(['hashed:no-user']);
    });
  });

  describe('RefreshSession', () => {
    beforeEach(() => register.execute(ana)); // the browser holds r1

    it('exchanges the token for a new pair of the same family', async () => {
      const session = await refresh.execute('r1');
      expect(session.refreshToken.token).toBe('r2');
      expect(familyOf('r2')).toBe(familyOf('r1'));
      await expect(refresh.execute('r2')).resolves.toMatchObject({
        refreshToken: { token: 'r3' },
      });
    });

    it('rejects an unknown token', async () => {
      await expect(refresh.execute('forged')).rejects.toMatchObject({ code: 'SESSION_INVALID' });
    });

    it('rejects an expired token', async () => {
      clock.advance(31 * 86_400_000);
      await expect(refresh.execute('r1')).rejects.toMatchObject({ code: 'SESSION_INVALID' });
    });

    it('rejects a token of a signed-out session', async () => {
      await signOut.execute('r1');
      await expect(refresh.execute('r1')).rejects.toMatchObject({ code: 'SESSION_INVALID' });
    });

    it('rejects the session of a deleted account', async () => {
      users.rows.clear();
      await expect(refresh.execute('r1')).rejects.toMatchObject({ code: 'SESSION_INVALID' });
    });

    it('revokes the whole family when a rotated token comes back after the grace period', async () => {
      await refresh.execute('r1'); // the user now holds r2
      clock.advance(REFRESH_REUSE_GRACE_MS);
      await expect(refresh.execute('r1')).rejects.toMatchObject({
        code: 'REFRESH_TOKEN_REUSED',
      });
      // The legitimate r2 dies with it: whoever has it must sign in again.
      await expect(refresh.execute('r2')).rejects.toMatchObject({ code: 'SESSION_INVALID' });
    });

    it('forgives a retry within the grace period while the successor is unused', async () => {
      await refresh.execute('r1'); // the response carrying r2 was lost
      clock.advance(REFRESH_REUSE_GRACE_MS - 1);
      const retry = await refresh.execute('r1');
      expect(retry.refreshToken.token).toBe('r3');
      // r2 was exchanged in r1's place, so the chain is r3 alone: r2 showing up after its own
      // grace period is a reuse.
      clock.advance(REFRESH_REUSE_GRACE_MS);
      await expect(refresh.execute('r2')).rejects.toMatchObject({ code: 'REFRESH_TOKEN_REUSED' });
    });

    it('treats a retry within the grace period as reuse once the successor was used', async () => {
      await refresh.execute('r1');
      await refresh.execute('r2');
      await expect(refresh.execute('r1')).rejects.toMatchObject({ code: 'REFRESH_TOKEN_REUSED' });
      await expect(refresh.execute('r3')).rejects.toMatchObject({ code: 'SESSION_INVALID' });
    });

    it('forgives losing a race to the same client', async () => {
      // A concurrent request with r1 rotates it between this one's read and its write.
      tokens.beforeNextRotate = () => void refresh.execute('r1');
      const session = await refresh.execute('r1');
      expect(session.refreshToken.token).not.toBe('r1');
      const active = [...tokens.rows.values()].filter((t) => t.stateAt(clock.now()) === 'ACTIVE');
      expect(active).toHaveLength(1);
    });

    it('revokes the family when the race is lost and nothing is left to forgive', async () => {
      // A concurrent sign-out revokes the family between this request's read and its write.
      tokens.beforeNextRotate = () => void tokens.revokeFamily(familyOf('r1')!, clock.now());
      await expect(refresh.execute('r1')).rejects.toMatchObject({ code: 'SESSION_INVALID' });
    });

    it('revokes the family when other requests keep winning the race', async () => {
      // Another holder of the same family rotates whatever this request is about to rotate,
      // twice in a row: that is two parties using one session.
      const rotateBehind = (hash: string, id: string) => () => {
        const token = [...tokens.rows.values()].find((t) => t.tokenHash === hash)!;
        const { rotated, next } = token.rotate({ id, tokenHash: `h(${id})` }, clock.now());
        tokens.rows.set(rotated.id, rotated);
        tokens.rows.set(next.id, next);
        tokens.beforeNextRotate = rotateBehind(`h(${id})`, `${id}'`);
      };
      tokens.beforeNextRotate = rotateBehind('h(r1)', 'x');
      await expect(refresh.execute('r1')).rejects.toMatchObject({ code: 'REFRESH_TOKEN_REUSED' });
      expect([...tokens.rows.values()].every((t) => t.revokedAt)).toBe(true);
    });
  });

  describe('SignOut', () => {
    beforeEach(() => register.execute(ana));

    it('revokes every token of the session', async () => {
      await refresh.execute('r1');
      await signOut.execute('r2');
      expect([...tokens.rows.values()].every((t) => t.revokedAt)).toBe(true);
    });

    it('does nothing without a token, with an unknown one or twice', async () => {
      await signOut.execute(undefined);
      await signOut.execute('unknown');
      await signOut.execute('r1');
      const [revoked] = [...tokens.rows.values()];
      clock.advance(1000);
      await signOut.execute('r1');
      expect([...tokens.rows.values()][0]?.revokedAt).toEqual(revoked?.revokedAt);
    });
  });
});
