/**
 * Stocktake arithmetic. Mirrored in functions/src/stock/stocktake.ts; both
 * files carry the same test table (stocktake.test.ts) so they cannot drift.
 *
 * Quantities are whole base units. Money is integer LKR cents.
 *
 * The rule that matters: the adjustment for a counted line is the count minus
 * the balance NOW, not minus the quantity frozen when the count started. Sales
 * and loading made while people were counting are therefore respected.
 */

import { MAX_QUANTITY } from './units';

export const STOCKTAKE_STATUSES = ['counting', 'review', 'finished', 'cancelled'] as const;
export type StocktakeStatus = (typeof STOCKTAKE_STATUSES)[number];

/** Most products one stocktake may hold (a document stays well under 1 MiB). */
export const MAX_STOCKTAKE_LINES = 5000;

export type StocktakeLine = {
  productId: string;
  /** Frozen from stockBalances when the count started. */
  expected: number;
  /** Null until counted; a null line is left alone when the count finishes. */
  counted: number | null;
};

export type ProblemReason = 'invalid_count' | 'negative';

export type PlannedLine = StocktakeLine & {
  /** The balance at the moment of finishing. */
  balance: number;
  /** counted - balance; 0 for an uncounted line. */
  difference: number;
};

export type FinishPlan = {
  lines: PlannedLine[];
  /** Counted lines whose difference is not zero: one adjustment movement each. */
  changes: PlannedLine[];
  /** Lines that stop the whole finish. */
  problems: { productId: string; reason: ProblemReason }[];
};

function validCount(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0 && value <= MAX_QUANTITY;
}

/**
 * Compares counted lines with the balances read now. Uncounted lines are kept
 * with a difference of 0. A line is a problem when its count is not a whole
 * number of at least 0, or when posting it would take the location below zero
 * (never the case for a valid count, which becomes the new balance; the check
 * guards a corrupted document).
 */
export function planFinish(
  lines: readonly StocktakeLine[],
  balanceOf: (productId: string) => number,
  allowNegative: boolean,
): FinishPlan {
  const planned: PlannedLine[] = [];
  const problems: FinishPlan['problems'] = [];
  for (const line of lines) {
    const balance = balanceOf(line.productId);
    if (line.counted === null) {
      planned.push({ ...line, balance, difference: 0 });
      continue;
    }
    if (!validCount(line.counted)) {
      problems.push({ productId: line.productId, reason: 'invalid_count' });
      planned.push({ ...line, balance, difference: 0 });
      continue;
    }
    const difference = line.counted - balance;
    if (!allowNegative && balance + difference < 0) {
      problems.push({ productId: line.productId, reason: 'negative' });
    }
    planned.push({ ...line, balance, difference });
  }
  return { lines: planned, changes: planned.filter((line) => line.difference !== 0), problems };
}

/** The movement fields that post one difference at `location`. */
export function differenceMovement(
  location: string,
  difference: number,
): { qty: number; fromLocation: string | null; toLocation: string | null } {
  return difference > 0
    ? { qty: difference, fromLocation: null, toLocation: location }
    : { qty: -difference, fromLocation: location, toLocation: null };
}

/** Counted lines as the live `counts` map of the document updates them. */
export function applyCounts(
  lines: readonly StocktakeLine[],
  counts: Readonly<Record<string, number | null>>,
): StocktakeLine[] {
  return lines.map((line) =>
    Object.prototype.hasOwnProperty.call(counts, line.productId)
      ? { ...line, counted: counts[line.productId] ?? null }
      : line,
  );
}

/** Quantity times cost per unit, in cents, for the absolute size of a change. */
export function changeValue(qty: number, costCents: number): number {
  const value = Math.abs(qty) * costCents;
  if (!Number.isSafeInteger(value)) throw new RangeError('Stock value is too large');
  return value;
}

/**
 * Whether a value in cents needs an owner or manager to approve it first.
 * A threshold of 0 means every adjustment is allowed without approval.
 */
export function needsApproval(valueCents: number, thresholdCents: number): boolean {
  return thresholdCents > 0 && valueCents > thresholdCents;
}
