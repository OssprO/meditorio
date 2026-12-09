import { HttpBackend, HttpClient, HttpErrorResponse } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import type { AuthResponse, LoginRequest, RegisterRequest, UserDto } from '@meditorio/contracts';
import { firstValueFrom } from 'rxjs';

/** Refresh this long before the access token expires, so no request carries a stale one. */
export const REFRESH_AHEAD_MS = 60_000;
/** The Web Locks name every tab of the app shares (PLAN.md Hito 4). */
export const REFRESH_LOCK = 'meditorio-refresh';

interface ActiveSession {
  readonly accessToken: string;
  readonly expiresAt: number;
  readonly user: UserDto;
}

/**
 * The signed-in user and their access token, in memory only. The refresh token lives in an
 * httpOnly cookie the browser sends to `/api/auth/refresh`.
 *
 * Refreshes go one at a time: in this tab through one shared promise, and across tabs through
 * `navigator.locks`. Two refreshes with the same cookie would both rotate it, and the browser
 * could keep the one that already rotated; the next refresh, after the API's 30 s grace, would
 * revoke the whole session.
 *
 * Its own calls skip the interceptors (`HttpBackend`), so a 401 here never loops into a refresh.
 */
@Injectable({ providedIn: 'root' })
export class Session {
  private readonly http = new HttpClient(inject(HttpBackend));
  private readonly state = signal<ActiveSession | null>(null);
  private refreshing: Promise<string | null> | null = null;

  readonly user = computed(() => this.state()?.user ?? null);
  readonly signedIn = computed(() => this.state() !== null);

  /** At start-up: picks up the session the refresh cookie still holds, if any. */
  async restore(): Promise<void> {
    await this.refresh();
  }

  async signIn(credentials: LoginRequest): Promise<void> {
    this.start(await firstValueFrom(this.http.post<AuthResponse>('/api/auth/login', credentials)));
  }

  async register(account: RegisterRequest): Promise<void> {
    this.start(await firstValueFrom(this.http.post<AuthResponse>('/api/auth/register', account)));
  }

  /** Ends the session on the server too; locally it ends even if the server is unreachable. */
  async signOut(): Promise<void> {
    try {
      await firstValueFrom(this.http.post('/api/auth/logout', {}));
    } finally {
      this.state.set(null);
    }
  }

  /** The session stopped working (refresh refused): forget it. */
  expire(): void {
    this.state.set(null);
  }

  /** After `PATCH /api/users/me`. */
  updateUser(user: UserDto): void {
    const current = this.state();
    if (current) this.state.set({ ...current, user });
  }

  /** A token good for at least a minute more, refreshing first if needed; null if signed out. */
  async accessToken(now = Date.now()): Promise<string | null> {
    const current = this.state();
    if (!current) return null;
    if (current.expiresAt - now > REFRESH_AHEAD_MS) return current.accessToken;
    return this.refresh();
  }

  /**
   * A new access token from the refresh cookie, or null when there is no session any more. One
   * refresh at a time: callers that arrive meanwhile share it.
   */
  refresh(): Promise<string | null> {
    this.refreshing ??= this.lock(() => this.refreshNow()).finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }

  private async refreshNow(): Promise<string | null> {
    try {
      const response = await firstValueFrom(this.http.post<AuthResponse>('/api/auth/refresh', {}));
      this.start(response);
      return response.accessToken;
    } catch (error) {
      // 401: the cookie is gone or revoked, so the session is over.
      if (error instanceof HttpErrorResponse && error.status === 401) {
        this.state.set(null);
        return null;
      }
      // Offline or a server error: a session we had stays (the request that needed the token
      // fails instead); at start-up, with none yet, the app simply starts signed out.
      if (this.state()) throw error;
      return null;
    }
  }

  private lock<T>(task: () => Promise<T>): Promise<T> {
    const locks = (globalThis.navigator as Navigator | undefined)?.locks;
    return locks ? locks.request(REFRESH_LOCK, task) : task();
  }

  private start(response: AuthResponse): void {
    this.state.set({
      accessToken: response.accessToken,
      expiresAt: Date.parse(response.accessTokenExpiresAt),
      user: response.user,
    });
  }
}
