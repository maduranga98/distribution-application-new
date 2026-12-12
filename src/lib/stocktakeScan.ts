/** Counting-screen helpers: progress, and what a scan means. Dashboard only. */

import type { StocktakeLine } from './stocktake';
import { MAX_QUANTITY } from './units';

/** How many lines are counted, out of all of them. */
export function countProgress(lines: readonly StocktakeLine[]): { counted: number; total: number } {
  return { counted: lines.filter((line) => line.counted !== null).length, total: lines.length };
}

/**
 * The product a scanned code names: a barcode, or failing that a product code.
 * Only products that are lines of this count are considered. Leading and
 * trailing spaces (scanners add a newline) are ignored; matching is exact.
 */
export function findScanned(
  products: readonly { id: string; barcode: string; code: string }[],
  scanned: string,
): string | null {
  const code = scanned.trim();
  if (code === '') return null;
  const byBarcode = products.find((product) => product.barcode !== '' && product.barcode === code);
  if (byBarcode) return byBarcode.id;
  return products.find((product) => product.code === code)?.id ?? null;
}

/** One more than the current count (a scan adds one); an uncounted line starts at 1. */
export function addOne(current: number | null): number {
  return Math.min((current ?? 0) + 1, MAX_QUANTITY);
}
