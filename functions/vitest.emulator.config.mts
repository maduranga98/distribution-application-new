import { defineConfig } from 'vitest/config';

// Runs against the Firestore emulator: `npm run test:emulator` from the repo root.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.emulator.test.ts'],
    testTimeout: 30_000,
    // One emulator serves every file, and the demo reset writes thousands of documents, so
    // files run one after another. In parallel they starve each other into timeouts.
    fileParallelism: false,
  },
});
