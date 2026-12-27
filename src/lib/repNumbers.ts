/**
 * Invoice numbers on a rep device. reserveInvoiceBlock hands out ranges; the
 * device uses them one by one, offline too. A number is never used twice.
 */

export type NumberRange = { start: number; end: number };

/** Ranges with numbers left, oldest first; `start` moves up as numbers are used. */
export type NumberPool = { ranges: NumberRange[] };

/** Ask for another block when fewer numbers than this are left. */
export const LOW_NUMBERS = 50;

export const EMPTY_POOL: NumberPool = { ranges: [] };

export function remainingNumbers(pool: NumberPool): number {
  return pool.ranges.reduce((sum, range) => sum + Math.max(0, range.end - range.start + 1), 0);
}

export function addRange(pool: NumberPool, range: NumberRange): NumberPool {
  if (!Number.isSafeInteger(range.start) || !Number.isSafeInteger(range.end)) return pool;
  if (range.start < 1 || range.end < range.start) return pool;
  if (pool.ranges.some((r) => r.end === range.end)) return pool;
  return { ranges: [...pool.ranges, range].sort((a, b) => a.start - b.start) };
}

/** The next number and the pool without it, or null when the pool is empty. */
export function takeNumber(pool: NumberPool): { seq: number; pool: NumberPool } | null {
  const [first, ...rest] = pool.ranges;
  if (!first) return null;
  const left = { start: first.start + 1, end: first.end };
  return { seq: first.start, pool: { ranges: left.start <= left.end ? [left, ...rest] : rest } };
}

export function parsePool(raw: string | null): NumberPool {
  if (!raw) return EMPTY_POOL;
  try {
    const value = JSON.parse(raw) as { ranges?: unknown };
    if (!Array.isArray(value.ranges)) return EMPTY_POOL;
    return value.ranges.reduce<NumberPool>(
      (pool, range) => addRange(pool, range as NumberRange),
      EMPTY_POOL,
    );
  } catch {
    return EMPTY_POOL;
  }
}

/** INV-ABC-000123 */
export function invoiceNumber(prefix: string, repCode: string, seq: number): string {
  return `${prefix}-${repCode}-${String(seq).padStart(6, '0')}`;
}
