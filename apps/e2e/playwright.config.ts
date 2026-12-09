import { defineConfig, devices } from '@playwright/test';

// End-to-end: the PWA (ng serve) against the real API and PostgreSQL 18 (PLAN.md Hito 4).
// `pnpm test:e2e` from the root; Docker must be running for the database container.

const API_PORT = 3100;
const WEB_PORT = 4300;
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
      reuseExistingServer: !ci,
      stdout: 'pipe',
    },
    {
      command: `pnpm --filter @meditorio/web exec ng serve --port ${WEB_PORT} --proxy-config ../e2e/proxy.e2e.json`,
      url: `http://localhost:${WEB_PORT}`,
      timeout: 180_000,
      reuseExistingServer: !ci,
    },
  ],
});
