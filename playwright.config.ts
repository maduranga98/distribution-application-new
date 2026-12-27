import { defineConfig } from '@playwright/test';

/**
 * End-to-end tests run the real dashboard against the Firebase emulators
 * (Auth, Firestore, Functions, Storage). Start everything with:
 *
 *   npm run e2e
 *
 * which builds the functions, then runs `firebase emulators:exec` around this
 * suite. Functions send SMS through the emulator-only fake provider.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 15_000 },
  // One shared emulator and one story per file: run in order, no parallelism.
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:5174',
    viewport: { width: 1440, height: 900 },
    trace: 'off',
    screenshot: 'only-on-failure',
  },
  outputDir: 'e2e/.results',
  webServer: [
    {
      command: 'npx vite --mode e2e --host 127.0.0.1 --port 5174 --strictPort',
      url: 'http://127.0.0.1:5174',
      reuseExistingServer: true,
      timeout: 120_000,
    },
    // The rep field app (e2e/rep.spec.ts).
    {
      command: 'npx vite -c rep/vite.config.ts --mode e2e --host 127.0.0.1 --port 5175 --strictPort',
      url: 'http://127.0.0.1:5175',
      reuseExistingServer: true,
      timeout: 120_000,
    },
  ],
});
