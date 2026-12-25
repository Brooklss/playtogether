import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Whole fights are simulated in some tests; the default 5 s is too tight on a busy machine.
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 120000 },
});
