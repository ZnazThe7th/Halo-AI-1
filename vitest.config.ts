import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    testTimeout: 20_000,
    hookTimeout: 40_000,
    expect: { poll: { timeout: 5_000 } }, // Halo waits a second before saving
    // The API reads its configuration from the environment, so files stay isolated from each other.
    pool: 'forks',
  },
});
