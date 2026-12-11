/**
 * Read-only records shown on a product's page: price history, stock by
 * location and recent stock movements. Stock balances and movements are
 * written by Cloud Functions; documents are read tolerantly.
 *
 * Shapes this module expects:
 *   stockBalances/{id}   { productId, locationType, locationId, qty }       qty in base units
 *   stockMovements/{id}  { productId, locationType, locationId, qty, type,
 *                          reference, createdAt }                           qty signed, base units
 *   a price history entry { at, by { uid, email, name, role }, source, old, new }
 * where locationType is 'store', 'distributor' or 'vehicle'.
 */

import { PRICE_FIELDS, type PartialPrices, type PriceField } from './pricing';
import { isRecord, readDate, readInt, readText } from './readers';

// ---------------------------------------------------------- price history

export const PRICE_SOURCES = ['form', 'import', 'bulk', 'priceList'] as const;
export type PriceSource = (typeof PRICE_SOURCES)[number];

export type PriceHistoryEntry = {
  id: string;
  at: Date | null;
  byName: string;
  byEmail: string;
  source: PriceSource | '';
  old: PartialPrices;
  next: PartialPrices;
  /** Set on price list history: the product the override belongs to. */
  productId: string;
};

function readPrices(source: Record<string, unknown>, key: string): PartialPrices {
  const raw = source[key];
  const data = isRecord(raw) ? raw : {};
  const prices: PartialPrices = {};
  for (const field of PRICE_FIELDS) {
    const value = data[field];
    if (typeof value === 'number' && Number.isSafeInteger(value)) prices[field] = value;
  }
  return prices;
}

function isPriceSource(value: string): value is PriceSource {
  return (PRICE_SOURCES as readonly string[]).includes(value);
}

export function parsePriceHistory(id: string, raw: unknown): PriceHistoryEntry {
  const data = isRecord(raw) ? raw : {};
  const by = isRecord(data.by) ? data.by : {};
  const source = readText(data, 'source');
  return {
    id,
    at: readDate(data, 'at'),
    byName: readText(by, 'name'),
    byEmail: readText(by, 'email'),
    source: isPriceSource(source) ? source : '',
    old: readPrices(data, 'old'),
    next: readPrices(data, 'new'),
    productId: readText(data, 'productId'),
  };
}

export type PriceChangeLine = {
  /** `${entry id}:${field}` */
  key: string;
  at: Date | null;
  who: string;
  source: PriceHistoryEntry['source'];
  productId: string;
  field: PriceField;
  /** null when the price was not set before (a first price or a new override). */
  from: number | null;
  /** null when the price was removed (an override that was taken away). */
  to: number | null;
};

/** One line per price that changed in each entry, newest entry first as given. */
export function toChangeLines(entries: readonly PriceHistoryEntry[]): PriceChangeLine[] {
  const lines: PriceChangeLine[] = [];
  for (const entry of entries) {
    for (const field of PRICE_FIELDS) {
      const from = entry.old[field] ?? null;
      const to = entry.next[field] ?? null;
      if (from === to) continue;
      lines.push({
        key: `${entry.id}:${field}`,
        at: entry.at,
        who: entry.byName || entry.byEmail,
        source: entry.source,
        productId: entry.productId,
        field,
        from,
        to,
      });
    }
  }
  return lines;
}

// ------------------------------------------------------------------ stock

export type StockBalance = {
  id: string;
  productId: string;
  /** The location string: store_{id}, dist_{id} or a vehicle id. */
  location: string;
  locationType: string;
  locationId: string;
  /** In base units; negative when stock went below zero. */
  qty: number;
};

/** The location string of a balance written before `location` was stored. */
function locationOf(type: string, id: string): string {
  if (type === 'store') return `store_${id}`;
  if (type === 'distributor') return `dist_${id}`;
  return id;
}

export function parseStockBalance(id: string, raw: unknown): StockBalance {
  const data = isRecord(raw) ? raw : {};
  const locationType = readText(data, 'locationType');
  const locationId = readText(data, 'locationId');
  return {
    id,
    productId: readText(data, 'productId'),
    location: readText(data, 'location') || locationOf(locationType, locationId),
    locationType,
    locationId,
    qty: readInt(data, 'qty'),
  };
}

/**
 * A stock movement. `qty` is positive; the direction is from `fromLocation`
 * to `toLocation`. A null location is outside the system (a supplier, a
 * write-off) and a `cust_` location is a customer.
 */
export type StockMovement = {
  id: string;
  type: string;
  productId: string;
  qty: number;
  fromLocation: string | null;
  toLocation: string | null;
  refType: string;
  refId: string;
  /** The human-readable number of the source document, when it has one. */
  refNo: string;
  /** The reason for an adjustment or opening movement. */
  note: string;
  createdBy: string;
  createdByName: string;
  distributorId: string;
  createdAt: Date | null;
};

function readLocation(data: Record<string, unknown>, key: string): string | null {
  const value = readText(data, key);
  return value === '' ? null : value;
}

export function parseStockMovement(id: string, raw: unknown): StockMovement {
  const data = isRecord(raw) ? raw : {};
  return {
    id,
    type: readText(data, 'type'),
    productId: readText(data, 'productId'),
    qty: readInt(data, 'qty'),
    fromLocation: readLocation(data, 'fromLocation'),
    toLocation: readLocation(data, 'toLocation'),
    refType: readText(data, 'refType'),
    refId: readText(data, 'refId'),
    refNo: readText(data, 'refNo'),
    note: readText(data, 'note'),
    createdBy: readText(data, 'createdBy'),
    createdByName: readText(data, 'createdByName'),
    distributorId: readText(data, 'distributorId'),
    createdAt: readDate(data, 'createdAt'),
  };
}

export function totalStock(balances: readonly StockBalance[]): number {
  return balances.reduce((sum, item) => sum + item.qty, 0);
}

/** Whether on-hand stock is at or below a set reorder level. */
export function isBelowReorder(total: number, reorderLevel: number): boolean {
  return reorderLevel > 0 && total <= reorderLevel;
}
