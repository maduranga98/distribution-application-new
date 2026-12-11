/**
 * Merging duplicate customers, kept deliberately simple and safe.
 *
 * The customer you keep stays as it is and gains a "merged from" note. The
 * duplicate is deactivated and points at the kept customer (`mergedInto`).
 * Nothing historical moves: bills, returns, payments and balances stay on the
 * duplicate's own id. Nothing is deleted.
 */

import type { Customer, MergedFrom } from './customers';

export type MergeProblem =
  'same' | 'otherDistributor' | 'keepMerged' | 'dropMerged' | 'keepInactive';

export type MergeCheck = { ok: true } | { ok: false; problem: MergeProblem };

/** Whether `drop` may be merged into `keep`. */
export function checkMerge(keep: Customer, drop: Customer): MergeCheck {
  if (keep.id === drop.id) return { ok: false, problem: 'same' };
  if (keep.distributorId !== drop.distributorId) return { ok: false, problem: 'otherDistributor' };
  if (keep.mergedInto !== '') return { ok: false, problem: 'keepMerged' };
  if (drop.mergedInto !== '') return { ok: false, problem: 'dropMerged' };
  if (!keep.active) return { ok: false, problem: 'keepInactive' };
  return { ok: true };
}

/** The "merged from" note added to the kept customer. `at` is a YYYY-MM-DD date. */
export function mergedNote(drop: Customer, at: string): MergedFrom {
  return { id: drop.id, code: drop.code, name: drop.name, at };
}

/** A line such as "ABC-12 · Perera Stores (merged 11 Dec 2026)" is built by the page; this is the sort key. */
export function sortMerged(list: readonly MergedFrom[]): MergedFrom[] {
  return [...list].sort((a, b) => b.at.localeCompare(a.at) || a.code.localeCompare(b.code));
}
