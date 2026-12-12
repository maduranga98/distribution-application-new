import type { Firestore } from 'firebase-admin/firestore';
import { adminDb } from '../admin';
import { rebuildPartyBalance, type RecalcResult as PartyResult } from '../finance/recalc';
import { rebuildTotals } from '../stats/triggers';
import { rebuildLocation, type RecalcResult as LocationResult } from '../stock/recalcBalances';
import { isTracked, parseLocation } from '../stock/locations';

/**
 * Rebuilds everything derived from the append-only facts, for one company:
 *
 *   stock    every stockBalances document, from the applied stockMovements
 *   balances every customer's and distributor's balance, from invoices,
 *            payments and adjustments (each correction is audited)
 *   totals   the overview's outstanding totals, from the balances above
 *
 * It is the repair tool: run it after restoring a backup, importing history,
 * or whenever the nightly balance check reports drift. Running it twice in a
 * row changes nothing the second time. dailyStats are not rebuilt (they have
 * no source of truth other than the events that already counted them).
 */

export type RecalcScope = 'stock' | 'balances' | 'totals';
export const ALL_SCOPES: readonly RecalcScope[] = ['stock', 'balances', 'totals'];

export type RecalcAllReport = {
  companyId: string;
  stock: { locations: number; products: number; corrected: number; failed: string[] };
  balances: { parties: number; corrected: number; failed: string[]; changes: PartyChange[] };
  totals: { distributors: number; customers: number } | null;
};

export type PartyChange = {
  partyType: 'customer' | 'distributor';
  partyId: string;
  before: number;
  after: number;
};

export type Progress = (line: string) => void;

/** Every location that holds, or ever held, stock for the company. */
export async function stockLocations(companyId: string, db: Firestore): Promise<string[]> {
  const company = db.doc(`companies/${companyId}`);
  const found = new Set<string>();
  const remember = (value: unknown): void => {
    const parsed = parseLocation(value);
    if (parsed && isTracked(parsed)) found.add(parsed.location);
  };
  for await (const doc of company.collection('stockBalances').select('location').stream()) {
    remember((doc as unknown as { get: (f: string) => unknown }).get('location'));
  }
  for await (const doc of company
    .collection('stockMovements')
    .select('fromLocation', 'toLocation')
    .stream()) {
    const snap = doc as unknown as { get: (f: string) => unknown };
    remember(snap.get('fromLocation'));
    remember(snap.get('toLocation'));
  }
  return [...found].sort();
}

export async function recalcAll(
  companyId: string,
  scopes: readonly RecalcScope[] = ALL_SCOPES,
  progress: Progress = () => undefined,
  db: Firestore = adminDb(),
): Promise<RecalcAllReport> {
  const report: RecalcAllReport = {
    companyId,
    stock: { locations: 0, products: 0, corrected: 0, failed: [] },
    balances: { parties: 0, corrected: 0, failed: [], changes: [] },
    totals: null,
  };
  const company = db.doc(`companies/${companyId}`);

  if (scopes.includes('stock')) {
    const locations = await stockLocations(companyId, db);
    report.stock.locations = locations.length;
    for (const location of locations) {
      try {
        const result: LocationResult = await rebuildLocation(companyId, location, db);
        report.stock.products += result.products;
        report.stock.corrected += result.corrected;
        if (result.corrected > 0) progress(`stock ${location}: ${result.corrected} corrected`);
      } catch (error) {
        report.stock.failed.push(location);
        progress(`stock ${location}: FAILED ${error instanceof Error ? error.message : error}`);
      }
    }
  }

  if (scopes.includes('balances')) {
    const parties: { partyType: 'customer' | 'distributor'; partyId: string }[] = [];
    for await (const doc of company.collection('distributors').select().stream()) {
      parties.push({ partyType: 'distributor', partyId: (doc as unknown as { id: string }).id });
    }
    for await (const doc of company.collection('customers').select().stream()) {
      parties.push({ partyType: 'customer', partyId: (doc as unknown as { id: string }).id });
    }
    report.balances.parties = parties.length;
    for (const { partyType, partyId } of parties) {
      try {
        const result: PartyResult = await rebuildPartyBalance(
          companyId,
          partyType,
          partyId,
          { uid: 'recalc-all', role: 'system' },
          db,
        );
        if (result.corrected) {
          report.balances.corrected += 1;
          report.balances.changes.push({
            partyType,
            partyId,
            before: result.before,
            after: result.after,
          });
          progress(`${partyType} ${partyId}: ${result.before} -> ${result.after}`);
        }
      } catch (error) {
        report.balances.failed.push(`${partyType}:${partyId}`);
        progress(
          `${partyType} ${partyId}: FAILED ${error instanceof Error ? error.message : error}`,
        );
      }
    }
  }

  if (scopes.includes('totals')) {
    report.totals = await rebuildTotals(companyId, db);
  }
  return report;
}
