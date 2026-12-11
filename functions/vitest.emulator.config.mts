import { defineConfig } from 'vitest/config';

// Runs against the Firestore emulator: `npm run test:emulator` from the repo root.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.emulator.test.ts'],
    testTimeout: 30_000,
  },
});
