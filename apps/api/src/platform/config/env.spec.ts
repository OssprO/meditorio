import { describe, expect, it } from 'vitest';
import { validateEnv } from './env.js';

const valid = {
  DATABASE_URL: 'postgresql://meditorio:meditorio@localhost:5435/meditorio',
  JWT_SECRET: 'x'.repeat(32),
  ACTION_TOKEN_SECRET: 'y'.repeat(32),
};

describe('validateEnv', () => {
  it('fills the defaults', () => {
    const env = validateEnv(valid);
    expect(env).toMatchObject({ NODE_ENV: 'development', PORT: 3000, JOBS_ENABLED: true });
    expect(env.TRUST_PROXY).toEqual([]);
  });

  it('splits the trusted proxies', () => {
    expect(validateEnv({ ...valid, TRUST_PROXY: 'loopback, uniquelocal' }).TRUST_PROXY).toEqual([
      'loopback',
      'uniquelocal',
    ]);
  });

  it('takes the VAPID keys in pairs', () => {
    expect(validateEnv(valid).VAPID_PUBLIC_KEY).toBeUndefined();
    expect(validateEnv({ ...valid, VAPID_PUBLIC_KEY: 'a', VAPID_PRIVATE_KEY: 'b' })).toMatchObject({
      VAPID_SUBJECT: 'mailto:admin@osspro.site',
    });
    expect(() => validateEnv({ ...valid, VAPID_PUBLIC_KEY: 'a', VAPID_PRIVATE_KEY: ' ' })).toThrow(
      /VAPID_PRIVATE_KEY/,
    );
  });

  it('lists every invalid variable', () => {
    expect(() => validateEnv({ DATABASE_URL: 'mysql://x', JWT_SECRET: 'short' })).toThrow(
      /DATABASE_URL[\s\S]*JWT_SECRET/,
    );
  });
});
