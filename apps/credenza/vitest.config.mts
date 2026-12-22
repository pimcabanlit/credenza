import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.{ts,tsx}'],
    environment: 'node',
    // Many tests build the whole synthetic book, over 5 seconds on a slow CI runner; the same limit as core's.
    testTimeout: 30_000,
  },
});
