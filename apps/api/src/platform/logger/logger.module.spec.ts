import { describe, expect, it } from 'vitest';
import { requestLogFields } from './logger.module.js';

describe('requestLogFields', () => {
  it('drops the query string, where action links carry their token', () => {
    expect(
      requestLogFields({ id: 7, method: 'GET', url: '/api/doses/d1/actions/take?t=secret.jwt' }),
    ).toEqual({ id: 7, method: 'GET', url: '/api/doses/d1/actions/take' });
  });
});
