import { MAX_QUANTITY } from '../stock/limits';
import { isDateString } from './dates';

export const CLOSING_STATUSES = ['submitted', 'approved', 'rejected', 'adjusted'] as const;
export type ClosingStatus = (typeof CLOSING_STATUSES)[number];

export const SHORTAGE_STATUSES = ['open', 'recovered', 'written_off', 'waived'] as const;
export type ShortageStatus = (typeof SHORTAGE_STATUSES)[number];

/** What a shortage is about: goods missing, or cash or cheque value handed in short. */
export const SHORTAGE_KINDS = ['stock', 'cash', 'cheque'] as const;
export type ShortageKind = (typeof SHORTAGE_KINDS)[number];

/** The ways an open shortage is closed. */
export const RESOLUTIONS = ['recovered', 'written_off', 'waived'] as const;
export type Resolution = (typeof RESOLUTIONS)[number];

/** Most product lines on one closing; keeps every transaction well under 500 writes. */
export const MAX_CLOSING_LINES = 200;
/** Largest money amount, in LKR cents (Rs. 1,000,000,000.00). */
export const MAX_CENTS = 100_000_000_000;
export const MAX_CHEQUE_COUNT = 1000;
export const MAX_NOTE_LENGTH = 300;

export type StockLine = { productId: string; qty: number };

/** What the rep handed in (declared) or what the books say should be there (expected). */
export type Totals = {
  stock: StockLine[];
  /** Cash, in cents. */
  cash: number;
  /** Cheque value, in cents. */
  cheques: number;
  chequeCount: number;
};

/** Declared minus expected: negative is short, positive is over. Zero lines are left out. */
export type Differences = { stock: StockLine[]; cash: number; cheques: number };

export function isClosingStatus(value: unknown): value is ClosingStatus {
  return typeof value === 'string' && (CLOSING_STATUSES as readonly string[]).includes(value);
}

export function isShortageStatus(value: unknown): value is ShortageStatus {
  return typeof value === 'string' && (SHORTAGE_STATUSES as readonly string[]).includes(value);
}

export function isResolution(value: unknown): value is Resolution {
  return typeof value === 'string' && (RESOLUTIONS as readonly string[]).includes(value);
}

export function isShortageKind(value: unknown): value is ShortageKind {
  return typeof value === 'string' && (SHORTAGE_KINDS as readonly string[]).includes(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function safeInt(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

/** Document id of a closing: one per vehicle per day. */
export function closingId(vehicleId: string, date: string): string {
  return `${vehicleId}_${date}`;
}

/** True when `id` is the id a closing of this vehicle and date must have. */
export function hasValidClosingId(id: string, vehicleId: string, date: string): boolean {
  return isDateString(date) && id === closingId(vehicleId, date);
}

/**
 * Reads a list of { productId, qty } strictly: null when it is not a list, is too
 * long, repeats a product or has a quantity that is not a whole number of base
 * units from 0 up. A closing that fails this is never approved.
 */
export function readStockLines(raw: unknown): StockLine[] | null {
  if (!Array.isArray(raw) || raw.length > MAX_CLOSING_LINES) return null;
  const seen = new Set<string>();
  const lines: StockLine[] = [];
  for (const entry of raw as unknown[]) {
    if (!isRecord(entry)) return null;
    const { productId, qty } = entry;
    if (typeof productId !== 'string' || productId === '' || productId.length > 100) return null;
    if (seen.has(productId) || !safeInt(qty, 0, MAX_QUANTITY)) return null;
    seen.add(productId);
    lines.push({ productId, qty });
  }
  return lines;
}

/** Reads declared or expected totals strictly; null when anything is malformed. */
export function readTotals(raw: unknown): Totals | null {
  if (!isRecord(raw)) return null;
  const stock = readStockLines(raw.stock);
  if (stock === null) return null;
  const { cash, cheques, chequeCount } = raw;
  if (!safeInt(cash, 0, MAX_CENTS) || !safeInt(cheques, 0, MAX_CENTS)) return null;
  if (!safeInt(chequeCount, 0, MAX_CHEQUE_COUNT)) return null;
  return { stock, cash, cheques, chequeCount };
}
