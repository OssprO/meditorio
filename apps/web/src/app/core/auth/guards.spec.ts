import { safeNextUrl } from './guards';

describe('safeNextUrl', () => {
  it('keeps paths inside the app and drops anything else', () => {
    expect(safeNextUrl('/treatments/1')).toBe('/treatments/1');
    expect(safeNextUrl('//evil.example')).toBe('/today');
    expect(safeNextUrl('https://evil.example')).toBe('/today');
    expect(safeNextUrl(undefined)).toBe('/today');
  });
});
