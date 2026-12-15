/**
 * Command line for rebuildMarketReturnStats.
 *
 *   npm run rebuild:market-returns -- --company <companyId> [--emulator]
 *   npm run rebuild:market-returns -- --all-companies
 *
 * Same credentials rules as recalc:all: Application Default Credentials and
 * GCLOUD_PROJECT against a real project, or --emulator for the local emulators.
 */
import { adminDb } from '../admin';
import { rebuildMarketReturnStats } from './rebuildMarketReturns';

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

async function main(): Promise<void> {
  if (flag('emulator')) {
    process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
    process.env.GCLOUD_PROJECT ??= 'demo-distribution';
  } else if (!process.env.GCLOUD_PROJECT && !process.env.GOOGLE_CLOUD_PROJECT) {
    throw new Error('Set GCLOUD_PROJECT (or pass --emulator).');
  }
  const db = adminDb();
  const ids: string[] = [];
  const one = option('company');
  if (one) ids.push(one);
  else if (flag('all-companies')) {
    for (const doc of (await db.collection('companies').select().get()).docs) ids.push(doc.id);
  } else {
    throw new Error('Pass --company <id> or --all-companies.');
  }
  for (const companyId of ids) {
    const r = await rebuildMarketReturnStats(companyId, db, (line) => console.log(`  ${line}`));
    console.log(
      `Company ${companyId}: ${r.scanned} read, ${r.applied} counted now, ${r.duplicate} already counted, ${r.ignored} not countable`,
    );
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
