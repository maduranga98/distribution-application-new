/**
 * Command line for recalcAll.
 *
 *   npm run recalc:all -- --company <companyId> [--only stock,balances,totals] [--emulator]
 *   npm run recalc:all -- --all-companies
 *
 * Against a real project it uses Application Default Credentials
 * (gcloud auth application-default login, or GOOGLE_APPLICATION_CREDENTIALS)
 * and GCLOUD_PROJECT. With --emulator it talks only to the local emulators.
 */
import { adminDb } from '../admin';
import { ALL_SCOPES, recalcAll, type RecalcScope } from './recalcAll';

function flag(name: string): boolean {
  return process.argv.includes(`--${name}`);
}

function option(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function scopes(): RecalcScope[] {
  const only = option('only');
  if (!only) return [...ALL_SCOPES];
  const wanted = only.split(',').map((part) => part.trim());
  const bad = wanted.filter((part) => !(ALL_SCOPES as readonly string[]).includes(part));
  if (bad.length > 0)
    throw new Error(`Unknown scope: ${bad.join(', ')}. Use stock, balances, totals.`);
  return wanted as RecalcScope[];
}

async function main(): Promise<void> {
  if (flag('emulator')) {
    process.env.FIRESTORE_EMULATOR_HOST ??= '127.0.0.1:8080';
    process.env.FIREBASE_AUTH_EMULATOR_HOST ??= '127.0.0.1:9099';
    process.env.GCLOUD_PROJECT ??= 'demo-distribution';
  } else if (!process.env.GCLOUD_PROJECT && !process.env.GOOGLE_CLOUD_PROJECT) {
    throw new Error('Set GCLOUD_PROJECT (or pass --emulator).');
  }

  const db = adminDb();
  const companyIds: string[] = [];
  const one = option('company');
  if (one) companyIds.push(one);
  else if (flag('all-companies')) {
    for (const doc of (await db.collection('companies').select().get()).docs)
      companyIds.push(doc.id);
  } else {
    throw new Error('Pass --company <id> or --all-companies.');
  }

  let problems = 0;
  for (const companyId of companyIds) {
    console.log(`\nCompany ${companyId}`);
    const report = await recalcAll(companyId, scopes(), (line) => console.log(`  ${line}`), db);
    console.log(
      `  stock: ${report.stock.locations} locations, ${report.stock.corrected} balances corrected`,
    );
    console.log(
      `  balances: ${report.balances.parties} parties, ${report.balances.corrected} corrected`,
    );
    if (report.totals) {
      console.log(
        `  totals: ${report.totals.customers} customers, ${report.totals.distributors} distributors`,
      );
    }
    problems += report.stock.failed.length + report.balances.failed.length;
  }
  if (problems > 0) {
    console.error(`\n${problems} item(s) failed. Read the lines above and run again.`);
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
