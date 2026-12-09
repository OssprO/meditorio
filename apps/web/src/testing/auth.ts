import type { AuthResponse } from '@meditorio/contracts';

/** What register, login and refresh answer, with a token that lasts 15 min by default. */
export function authResponse(token: string, expiresInMs = 15 * 60_000): AuthResponse {
  return {
    accessToken: token,
    accessTokenExpiresAt: new Date(Date.now() + expiresInMs).toISOString(),
    user: {
      id: 'u1',
      email: 'ana@example.com',
      name: 'Ana',
      timezone: 'America/Mexico_City',
      createdAt: '2026-12-01T00:00:00Z',
    },
  };
}
