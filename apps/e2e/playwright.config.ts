import { defineConfig, devices } from '@playwright/test';

// End-to-end: the PWA (ng serve) against the real API and PostgreSQL 18 (PLAN.md Hito 4).
// `pnpm test:e2e` from the root; Docker must be running for the database container.

// Meditorio's own ports (8064 in production), so another project's test servers on the usual
// 3100/4300 never get in the way. Keep proxy.e2e.json in step with API_PORT.
const API_PORT = 3164;
const WEB_PORT = 4364;
const ci = Boolean(process.env['CI']);

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  reporter: ci ? [['list'], ['html', { open: 'never' }]] : 'list',
  timeout: 60_000,
  use: {
    baseURL: `http://localhost:${WEB_PORT}`,
    ...devices['Pixel 7'],
    locale: 'es-MX',
    timezoneId: 'America/Mexico_City',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'android-chrome', use: { ...devices['Pixel 7'] } }],
  webServer: [
    {
      command: 'pnpm --filter @meditorio/api build && node scripts/start-api.mjs',
      url: `http://localhost:${API_PORT}/api/health`,
      env: { E2E_API_PORT: String(API_PORT) },
      timeout: 180_000,
      // Always our own server: a busy port fails loudly instead of testing someone else's app.
      reuseExistingServer: false,
      stdout: 'pipe',
    },
    {
      command: `pnpm --filter @meditorio/web exec ng serve --port ${WEB_PORT} --proxy-config ../e2e/proxy.e2e.json`,
      url: `http://localhost:${WEB_PORT}`,
      timeout: 180_000,
      // Always our own server: a busy port fails loudly instead of testing someone else's app.
      reuseExistingServer: false,
    },
  ],
});
