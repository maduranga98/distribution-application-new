import type { Firestore } from 'firebase-admin/firestore';
import { adminDb } from '../admin';
import { applyMarketReturnStats } from './apply';

export type RebuildMarketReturnsResult = {
  /** Market returns read. */
  scanned: number;
  /** Counted now: they had no marker yet (days before marketReturnValue existed). */
  applied: number;
  /** Already counted (by the trigger or an earlier run); left alone. */
  duplicate: number;
  /** Not countable (no distributor or no value). */
  ignored: number;
};

/**
 * Back-fills `marketReturnValue` on the dailyStats of days that were written
 * before the field existed. It replays every marketReturns document through the
 * same applier the trigger uses, under the same marker (mret_{returnNo}), so it
 * is safe to run twice and safe next to the live trigger: a return is counted
 * exactly once. Run it with `npm run rebuild:market-returns -- --company <id>`.
 */
export async function rebuildMarketReturnStats(
  companyId: string,
  db: Firestore = adminDb(),
  onProgress: (line: string) => void = () => undefined,
): Promise<RebuildMarketReturnsResult> {
  const result: RebuildMarketReturnsResult = { scanned: 0, applied: 0, duplicate: 0, ignored: 0 };
  for await (const doc of db.collection(`companies/${companyId}/marketReturns`).stream()) {
    const snap = doc as unknown as { id: string; data: () => Record<string, unknown> };
    result.scanned += 1;
    const outcome = await applyMarketReturnStats(companyId, snap.id, snap.data(), db);
    if (outcome.status === 'applied') result.applied += 1;
    else if (outcome.status === 'duplicate') result.duplicate += 1;
    else result.ignored += 1;
    if (result.scanned % 200 === 0) onProgress(`${result.scanned} market returns read`);
  }
  return result;
}
