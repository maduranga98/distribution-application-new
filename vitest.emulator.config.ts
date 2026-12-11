import { defineConfig } from 'vitest/config';

// Security rules and Cloud Functions tests need the Firebase emulators:
// npm run test:emulator
export default defineConfig({
  test: {
    environment: 'node',
    include: ['emulator-tests/**/*.test.ts', 'functions/test/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
