// In-memory stand-ins for the ports, for the use cases' unit tests. The Prisma adapters they
// replace are covered by the integration tests (test/*.int-spec.ts).
import { randomUUID } from 'node:crypto';
import { DoseStatus, OPEN_DOSE_STATUSES, type PushPayload } from '@meditorio/contracts';
import type { Clock } from '../platform/clock/clock.js';
import type {
  AccessToken,
  AccessTokenService,
  PasswordHasher,
  RefreshTokenRepository,
  SecretGenerator,
} from '../modules/auth/domain/ports.js';
import { RefreshToken } from '../modules/auth/domain/refresh-token.js';
import type { ActionClaims, ActionTokens } from '../modules/doses/domain/action-tokens.js';
import type {
  Dose,
  DoseChange,
  DoseRepository,
  DoseVersion,
} from '../modules/doses/domain/dose.js';
import type { DoseDispatchRepository, DueDose } from '../modules/doses/domain/notices.js';
import type {
  NewSubscription,
  PushDelivery,
  PushDevice,
  PushResult,
  PushSender,
  PushSubscriptionRepository,
  StoredSubscription,
} from '../modules/notifications/domain/push.js';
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

  set(at: Date): void {
    this.current = new Date(at);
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

  delete(id: string): Promise<void> {
    this.rows.delete(id);
    return Promise.resolve();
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

  deleteExpired(now: Date): Promise<number> {
    let deleted = 0;
    for (const token of [...this.rows.values()]) {
      if (token.expiresAt < now) {
        this.rows.delete(token.id);
        deleted++;
      }
    }
    return Promise.resolve(deleted);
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

// Doses and notifications.

export class FakeActionTokens implements ActionTokens {
  /** Signs by wrapping the claims: enough to check what the use cases put in a link. */
  sign(claims: ActionClaims): Promise<string> {
    return Promise.resolve(`signed:${JSON.stringify(claims)}`);
  }

  verify(token: string): Promise<ActionClaims | null> {
    if (!token.startsWith('signed:')) return Promise.resolve(null);
    return Promise.resolve(JSON.parse(token.slice('signed:'.length)) as ActionClaims);
  }
}

export class InMemoryDoses implements DoseRepository {
  readonly rows = new Map<string, Dose & { userId: string }>();
  /** Makes the next N `apply` calls lose a race, as if another request changed the dose. */
  racesToLose = 0;

  add(userId: string, dose: Partial<Dose> & Pick<Dose, 'scheduledAt'>): Dose {
    const stored = {
      id: randomUUID(),
      treatmentId: 't1',
      medicationId: 'm1',
      diagnosisName: 'Faringitis',
      medicationName: 'Amoxicilina 500 mg',
      dosage: '1 cápsula',
      instructions: null,
      effectiveAt: dose.scheduledAt,
      status: DoseStatus.PENDING,
      snoozeCount: 0,
      resolvedAt: null,
      ...dose,
      userId,
    };
    this.rows.set(stored.id, stored);
    return stored;
  }

  findOwned(userId: string, id: string): Promise<Dose | null> {
    const row = this.rows.get(id);
    return Promise.resolve(row && row.userId === userId ? row : null);
  }

  apply(id: string, expected: DoseVersion, change: DoseChange): Promise<boolean> {
    const row = this.rows.get(id);
    if (this.racesToLose > 0) {
      this.racesToLose--;
      return Promise.resolve(false);
    }
    if (
      !row ||
      row.status !== expected.status ||
      row.effectiveAt.getTime() !== expected.effectiveAt.getTime()
    ) {
      return Promise.resolve(false);
    }
    this.rows.set(
      id,
      change.kind === 'resolve'
        ? { ...row, status: change.status, resolvedAt: change.resolvedAt }
        : {
            ...row,
            status: DoseStatus.SNOOZED,
            effectiveAt: change.effectiveAt,
            snoozeCount: change.snoozeCount,
          },
    );
    return Promise.resolve(true);
  }

  listForDay(userId: string, from: Date, to: Date, openSince: Date): Promise<Dose[]> {
    return Promise.resolve(
      [...this.rows.values()].filter(
        (dose) =>
          dose.userId === userId &&
          dose.scheduledAt < to &&
          (dose.scheduledAt >= from ||
            (OPEN_DOSE_STATUSES.includes(dose.status) && dose.scheduledAt >= openSince)),
      ),
    );
  }
}

export class FakeDispatch implements DoseDispatchRepository {
  /** What each `claimDue` call returns, in order; then nothing. */
  readonly batches: DueDose[][] = [];
  readonly claims: { now: Date; limit: number }[] = [];
  missed = 0;
  completed = 0;
  /** Resolves the next claim only when released: to test overlapping runs. */
  gate: Promise<void> | null = null;

  async claimDue(now: Date, limit: number): Promise<DueDose[]> {
    this.claims.push({ now, limit });
    if (this.gate) await this.gate;
    return this.batches.shift() ?? [];
  }

  markMissed(): Promise<number> {
    return Promise.resolve(this.missed);
  }

  completeFinished(): Promise<number> {
    return Promise.resolve(this.completed);
  }
}

export class InMemorySubscriptions implements PushSubscriptionRepository {
  readonly rows = new Map<
    string,
    StoredSubscription & {
      userId: string;
      userAgent: string | null;
      createdAt: Date;
      updatedAt: Date;
    }
  >();

  constructor(private readonly clock: { now(): Date } = { now: () => new Date() }) {}

  save(userId: string, subscription: NewSubscription): Promise<string> {
    const existing = [...this.rows.values()].find((r) => r.endpoint === subscription.endpoint);
    const id = existing?.id ?? randomUUID();
    const now = this.clock.now();
    this.rows.set(id, {
      id,
      userId,
      endpoint: subscription.endpoint,
      p256dh: subscription.p256dh,
      auth: subscription.auth,
      userAgent: subscription.userAgent,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    });
    return Promise.resolve(id);
  }

  removeById(userId: string, id: string): Promise<void> {
    if (this.rows.get(id)?.userId === userId) this.rows.delete(id);
    return Promise.resolve();
  }

  listDevices(userId: string): Promise<PushDevice[]> {
    return Promise.resolve(
      [...this.rows.values()]
        .filter((row) => row.userId === userId)
        .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())
        .map(({ id, userAgent, createdAt, updatedAt }) => ({
          id,
          userAgent,
          createdAt,
          updatedAt,
        })),
    );
  }

  remove(userId: string, endpoint: string): Promise<void> {
    for (const row of [...this.rows.values()]) {
      if (row.userId === userId && row.endpoint === endpoint) this.rows.delete(row.id);
    }
    return Promise.resolve();
  }

  listForUser(userId: string): Promise<StoredSubscription[]> {
    return Promise.resolve([...this.rows.values()].filter((row) => row.userId === userId));
  }

  delete(id: string): Promise<void> {
    this.rows.delete(id);
    return Promise.resolve();
  }
}

export class FakePushSender implements PushSender {
  readonly sent: { endpoint: string; payload: PushPayload; delivery: PushDelivery }[] = [];
  /** What sending to an endpoint yields; `sent` when absent. */
  readonly results = new Map<string, PushResult>();

  constructor(public publicKey: string | null = 'public-key') {}

  send(
    subscription: StoredSubscription,
    payload: PushPayload,
    delivery: PushDelivery,
  ): Promise<PushResult> {
    this.sent.push({ endpoint: subscription.endpoint, payload, delivery });
    return Promise.resolve(this.results.get(subscription.endpoint) ?? 'sent');
  }
}
