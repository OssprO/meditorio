import { describe, expect, it } from 'vitest';
import { loginRequestSchema, registerRequestSchema, updateMeRequestSchema } from './auth.js';
import { canonicalTimeZone } from './time-zone.js';

const valid = { email: 'ana@example.com', name: 'Ana', password: 'correct horse' };

describe('registerRequestSchema', () => {
  it('normalizes the email and defaults the time zone', () => {
    const parsed = registerRequestSchema.parse({ ...valid, email: '  Ana@Example.COM ' });
    expect(parsed).toEqual({ ...valid, timezone: 'America/Mexico_City' });
  });

  it('returns the canonical spelling of the time zone', () => {
    const parsed = registerRequestSchema.parse({ ...valid, timezone: 'europe/madrid' });
    expect(parsed.timezone).toBe('Europe/Madrid');
  });

  it.each([
    ['an unknown time zone', { timezone: 'Mars/Olympus_Mons' }, 'timezone'],
    ['a short password', { password: 'short' }, 'password'],
    ['a huge password', { password: 'x'.repeat(129) }, 'password'],
    ['a malformed email', { email: 'ana@' }, 'email'],
    ['a blank name', { name: '   ' }, 'name'],
  ])('rejects %s', (_case, override, path) => {
    const result = registerRequestSchema.safeParse({ ...valid, ...override });
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((issue) => issue.path.join('.'))).toEqual([path]);
  });

  it('keeps the spaces of a password', () => {
    expect(registerRequestSchema.parse({ ...valid, password: ' 12345678 ' }).password).toBe(
      ' 12345678 ',
    );
  });
});

describe('loginRequestSchema', () => {
  it('accepts a password shorter than the current minimum', () => {
    expect(loginRequestSchema.safeParse({ email: valid.email, password: 'old' }).success).toBe(
      true,
    );
  });

  it('rejects an empty password', () => {
    expect(loginRequestSchema.safeParse({ email: valid.email, password: '' }).success).toBe(false);
  });
});

describe('updateMeRequestSchema', () => {
  it('accepts either field alone', () => {
    expect(updateMeRequestSchema.parse({ name: ' Bea ' })).toEqual({ name: 'Bea' });
    expect(updateMeRequestSchema.parse({ timezone: 'UTC' })).toEqual({ timezone: 'UTC' });
  });

  it('rejects an empty update', () => {
    expect(updateMeRequestSchema.safeParse({}).success).toBe(false);
  });
});

describe('canonicalTimeZone', () => {
  it('returns null for an empty or unknown zone', () => {
    expect(canonicalTimeZone('')).toBeNull();
    expect(canonicalTimeZone('Nowhere/Land')).toBeNull();
  });
});
