import { MAX_QUANTITY } from '../stock/limits';

export const LOADING_STATUSES = ['draft', 'posted', 'cancelled'] as const;
export type LoadingStatus = (typeof LOADING_STATUSES)[number];

/**
 * Most product lines on one loading. A line costs four writes when posted (the
 * movement, its processed marker and two balances), so 100 lines stay well
 * under the 500 writes of one transaction.
 */
export const MAX_LOADING_LINES = 100;
/** Largest unit price accepted, in LKR cents per base unit (Rs. 10,000,000.00). */
export const MAX_UNIT_PRICE = 1_000_000_000;
export const MAX_REASON_LENGTH = 200;

/** One product line of a loading. `qty` is base units, `unitPrice` integer LKR cents per base unit. */
export type LoadingLine = {
  productId: string;
  name: string;
  qty: number;
  unitPrice: number;
};

export function isLoadingStatus(value: unknown): value is LoadingStatus {
  return typeof value === 'string' && (LOADING_STATUSES as readonly string[]).includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeInt(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

/**
 * Reads the stored lines strictly: null when the list is empty, too long, has
 * a product twice or any line is malformed. A loading that fails this is never
 * posted, so stock is never moved on data the function does not understand.
 */
export function readLines(raw: unknown): LoadingLine[] | null {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_LOADING_LINES) return null;
  const seen = new Set<string>();
  const lines: LoadingLine[] = [];
  for (const entry of raw as unknown[]) {
    if (!isRecord(entry)) return null;
    const { productId, name, qty, unitPrice } = entry;
    if (typeof productId !== 'string' || productId === '' || productId.length > 100) return null;
    if (typeof name !== 'string' || name.length > 200) return null;
    if (seen.has(productId)) return null;
    if (!safeInt(qty, 1, MAX_QUANTITY)) return null;
    if (!safeInt(unitPrice, 0, MAX_UNIT_PRICE)) return null;
    seen.add(productId);
    lines.push({ productId, name, qty, unitPrice });
  }
  return lines;
}

/** The value of a sheet at the line prices, in cents. */
export function totalValue(lines: readonly LoadingLine[]): number {
  return lines.reduce((sum, line) => sum + line.qty * line.unitPrice, 0);
}
