// Starts what the E2E tests run against: PostgreSQL 18 in a throwaway container with the real
// migrations, then the built API on E2E_API_PORT. Playwright starts it (webServer) and stops
// it with a signal at the end; the container goes with it.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PostgreSqlContainer } from '@testcontainers/postgresql';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const api = resolve(root, 'apps/api');
const port = process.env.E2E_API_PORT ?? '3164';

const container = await new PostgreSqlContainer('postgres:18-alpine').start();
const databaseUrl = container.getConnectionUri();
execFileSync('pnpm', ['exec', 'prisma', 'migrate', 'deploy'], {
  cwd: api,
  env: { ...process.env, DATABASE_URL: databaseUrl },
  stdio: 'inherit',
});

const server = spawn('node', ['dist/main.js'], {
  cwd: api,
  stdio: 'inherit',
  env: {
    ...process.env,
    NODE_ENV: 'test',
    PORT: port,
    LOG_LEVEL: 'warn',
    DATABASE_URL: databaseUrl,
    JWT_SECRET: randomBytes(32).toString('hex'),
    ACTION_TOKEN_SECRET: randomBytes(32).toString('hex'),
    // No push service in the tests: the app shows notifications as off.
    VAPID_PUBLIC_KEY: '',
    VAPID_PRIVATE_KEY: '',
    JOBS_ENABLED: 'false',
    // Every test signs up or in; the default limit is for real people.
    AUTH_ATTEMPTS_PER_MINUTE: '1000',
  },
});

let stopping = false;
async function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  server.kill('SIGTERM');
  await container.stop().catch(() => undefined);
  process.exit(code);
}
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void stop());
server.on('exit', (code) => void stop(code ?? 1));
