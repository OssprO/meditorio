import { z } from 'zod';
import { DEFAULT_TIME_ZONE, PASSWORD_MAX_LENGTH, PASSWORD_MIN_LENGTH } from './rules.js';
import { canonicalTimeZone } from './time-zone.js';

// Requests of /api/auth and /api/users. The API validates with these schemas and the PWA's
// forms reuse them, so both sides apply the very same rules.

/** Stored and compared trimmed and in lower case: `Ana@Mail.com ` and `ana@mail.com` are one. */
export const emailSchema = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const nameSchema = z.string().trim().min(1).max(80);

/** An IANA zone, returned in its canonical spelling. */
export const timeZoneSchema = z.string().transform((value, context) => {
  const canonical = canonicalTimeZone(value.trim());
  if (!canonical) {
    context.addIssue({ code: 'custom', message: 'Unknown time zone' });
    return z.NEVER;
  }
  return canonical;
});

/** Never trimmed: spaces are part of a password. */
export const passwordSchema = z.string().min(PASSWORD_MIN_LENGTH).max(PASSWORD_MAX_LENGTH);

export const registerRequestSchema = z.object({
  email: emailSchema,
  name: nameSchema,
  password: passwordSchema,
  /** The browser's zone (`Intl.DateTimeFormat().resolvedOptions().timeZone`). */
  timezone: timeZoneSchema.default(DEFAULT_TIME_ZONE),
});
export type RegisterRequest = z.input<typeof registerRequestSchema>;

export const loginRequestSchema = z.object({
  email: emailSchema,
  // Only the upper bound: passwords set before a rule change must still be accepted.
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});
export type LoginRequest = z.input<typeof loginRequestSchema>;

export const updateMeRequestSchema = z
  .object({ name: nameSchema, timezone: timeZoneSchema })
  .partial()
  .refine((value) => value.name !== undefined || value.timezone !== undefined, {
    message: 'Nothing to update',
  });
export type UpdateMeRequest = z.input<typeof updateMeRequestSchema>;

/** `DELETE /users/me`: the password again, so a phone left unlocked cannot erase the account. */
export const deleteAccountRequestSchema = z.object({
  password: z.string().min(1).max(PASSWORD_MAX_LENGTH),
});
export type DeleteAccountRequest = z.input<typeof deleteAccountRequestSchema>;

/** The signed-in user, as every endpoint returns it. */
export interface UserDto {
  id: string;
  email: string;
  name: string;
  timezone: string;
  createdAt: string;
}

/**
 * Register, login and refresh. The refresh token never appears here: it travels only in an
 * httpOnly cookie that JavaScript cannot read.
 */
export interface AuthResponse {
  accessToken: string;
  /** ISO instant; refresh a little before it. */
  accessTokenExpiresAt: string;
  user: UserDto;
}
