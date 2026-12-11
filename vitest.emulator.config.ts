import { defineConfig } from 'vitest/config';

// Runs against the Firebase emulators: `npm run test:emulator`.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    // The emulators hold shared state, so files run one after another.
    fileParallelism: false,
  },
});
