/**
 * The credit filters of the Balances page. They narrow rows that are already
 * built; every active filter must match (and, not or).
 */

import type { BalanceRow } from './balances';

export type CreditFilters = {
  /** Balance above a credit limit that is set. */
  overLimit: boolean;
  /** At least this many days past due, or null for no filter. */
  overdueDays: number | null;
  onHold: boolean;
  openPromise: boolean;
};

export const NO_FILTERS: CreditFilters = {
  overLimit: false,
  overdueDays: null,
  onHold: false,
  openPromise: false,
};

export function hasActiveFilter(filters: CreditFilters): boolean {
  return filters.overLimit || filters.overdueDays !== null || filters.onHold || filters.openPromise;
}

export function isOverLimit(row: Pick<BalanceRow, 'balance' | 'creditLimit'>): boolean {
  return row.creditLimit > 0 && row.balance > row.creditLimit;
}

export function applyCreditFilters(
  rows: readonly BalanceRow[],
  filters: CreditFilters,
): BalanceRow[] {
  return rows.filter((row) => {
    if (filters.overLimit && !isOverLimit(row)) return false;
    if (
      filters.overdueDays !== null &&
      !(row.overdueDays > 0 && row.overdueDays >= filters.overdueDays)
    ) {
      return false;
    }
    if (filters.onHold && !row.creditHold) return false;
    if (filters.openPromise && !row.hasOpenPromise) return false;
    return true;
  });
}
