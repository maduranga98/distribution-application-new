/**
 * Seeds (or reseeds) the demo company.
 *
 *   npm run seed:demo -- --emulator          # local emulators, project demo-distribution
 *   npm run seed:demo -- --project <id>      # a real project; needs application default credentials
 *
 * Every company flagged isDemo is deleted first, then a fresh one is created.
 * Companies without the flag are never touched.
 */
import { adminDb } from '../admin';
import { runResetDemo } from './resetDemo';

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main(): Promise<void> {
  if (flag('emulator')) {
    process.env.GCLOUD_PROJECT ??= 'demo-distribution';
    process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
    process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
  } else {
    const project = option('project');
    if (!project) throw new Error('Pass --emulator, or --project <firebase project id>.');
    process.env.GCLOUD_PROJECT = project;
  }
  const result = await runResetDemo('seed-script', adminDb());
  console.log(JSON.stringify(result, null, 2));
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  },
);
