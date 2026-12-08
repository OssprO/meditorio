import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['src/**/*.spec.ts'],
    coverage: {
      include: ['src/**/*.ts'],
      exclude: ['**/*.spec.ts', '**/index.ts'],
      // The schedule engine decides when people take their medicine (PLAN.md, Hito 2).
      thresholds: { lines: 95, branches: 95, functions: 95, statements: 95 },
    },
  },
});
