// In-memory stand-ins for the ports, for the use cases' unit tests. The Prisma adapters they
// replace are covered by the integration tests (test/*.int-spec.ts).
import { randomUUID } from 'node:crypto';
import type { Clock } from '../platform/clock/clock.js';
import type {
  AccessToken,
  AccessTokenService,
  PasswordHasher,
  RefreshTokenRepository,
  SecretGenerator,
} from '../modules/auth/domain/ports.js';
import { RefreshToken } from '../modules/auth/domain/refresh-token.js';
import type {
  NewUser,
  ProfileChanges,
  User,
  UserRepository,
} from '../modules/users/domain/user.js';

export class FakeClock implements Clock {
  constructor(private current = new Date('2026-12-08T12:00:00Z')) {}

  now(): Date {
    return new Date(this.current);
  }

  advance(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

export class InMemoryUsers implements UserRepository {
  readonly rows = new Map<string, User>();

  constructor(private readonly clock: Clock) {}

  findById(id: string): Promise<User | null> {
    return Promise.resolve(this.rows.get(id) ?? null);
  }

  findByEmail(email: string): Promise<User | null> {
    return Promise.resolve([...this.rows.values()].find((u) => u.email === email) ?? null);
  }

  async create(user: NewUser): Promise<User | null> {
    if (await this.findByEmail(user.email)) return null;
    const created = { ...user, id: randomUUID(), createdAt: this.clock.now() };
    this.rows.set(created.id, created);
    return created;
  }

  update(id: string, changes: ProfileChanges): Promise<User | null> {
    const user = this.rows.get(id);
    if (!user) return Promise.resolve(null);
    const updated = {
      ...user,
      ...(changes.name !== undefined && { name: changes.name }),
      ...(changes.timezone !== undefined && { timezone: changes.timezone }),
    };
    this.rows.set(id, updated);
    return Promise.resolve(updated);
  }
}

export class InMemoryRefreshTokens implements RefreshTokenRepository {
  readonly rows = new Map<string, RefreshToken>();
  /** Runs once inside the next `rotate`, before its compare-and-set: a concurrent request. */
  beforeNextRotate: (() => void) | null = null;

  findByHash(tokenHash: string): Promise<RefreshToken | null> {
    return Promise.resolve([...this.rows.values()].find((t) => t.tokenHash === tokenHash) ?? null);
  }

  findById(id: string): Promise<RefreshToken | null> {
    return Promise.resolve(this.rows.get(id) ?? null);
  }

  add(token: RefreshToken): Promise<void> {
    this.rows.set(token.id, token);
    return Promise.resolve();
  }

  rotate(rotated: RefreshToken, next: RefreshToken): Promise<boolean> {
    const race = this.beforeNextRotate;
    this.beforeNextRotate = null;
    race?.();
    const stored = this.rows.get(rotated.id);
    if (!stored || stored.rotatedAt || stored.revokedAt) return Promise.resolve(false);
    this.rows.set(rotated.id, rotated);
    this.rows.set(next.id, next);
    return Promise.resolve(true);
  }

  revokeFamily(familyId: string, at: Date): Promise<void> {
    for (const token of this.rows.values()) {
      if (token.familyId === familyId && !token.revokedAt) {
        this.rows.set(token.id, RefreshToken.restore({ ...propsOf(token), revokedAt: at }));
      }
    }
    return Promise.resolve();
  }
}

export function propsOf(token: RefreshToken) {
  return {
    id: token.id,
    familyId: token.familyId,
    userId: token.userId,
    tokenHash: token.tokenHash,
    expiresAt: token.expiresAt,
    rotatedAt: token.rotatedAt,
    replacedById: token.replacedById,
    revokedAt: token.revokedAt,
  };
}

/** Readable stand-in: the "hash" of `pw` is `hashed:pw`. */
export class FakeHasher implements PasswordHasher {
  readonly verified: string[] = [];

  hash(password: string): Promise<string> {
    return Promise.resolve(`hashed:${password}`);
  }

  verify(passwordHash: string, password: string): Promise<boolean> {
    this.verified.push(passwordHash);
    return Promise.resolve(passwordHash === `hashed:${password}`);
  }
}

export class FakeAccessTokens implements AccessTokenService {
  constructor(private readonly clock: Clock) {}

  issue(userId: string): Promise<AccessToken> {
    return Promise.resolve({
      token: `access:${userId}`,
      expiresAt: new Date(this.clock.now().getTime() + 15 * 60_000),
    });
  }

  verify(token: string): Promise<string | null> {
    return Promise.resolve(token.startsWith('access:') ? token.slice('access:'.length) : null);
  }
}

/** Refresh tokens `r1`, `r2`…, stored as `h(r1)`… */
export class FakeSecrets implements SecretGenerator {
  private issued = 0;

  refreshToken(): { token: string; tokenHash: string } {
    const token = `r${++this.issued}`;
    return { token, tokenHash: this.hashRefreshToken(token) };
  }

  hashRefreshToken(token: string): string {
    return `h(${token})`;
  }
}
