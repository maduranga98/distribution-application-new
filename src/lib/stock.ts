/**
 * Stock page, adjustments and movement history: pure logic.
 *
 * Quantities are whole base units. Money is integer LKR cents: the value of
 * stock is quantity times the product's cost per base unit.
 */

import { z } from 'zod';
import { endOfDayColombo, startOfDayColombo } from './dates';
import { parseLocation } from './stockLocations';
import type { StockBalance, StockMovement } from './productHistory';
import type { Product } from './products';
import type { BaseUnit } from './units';
import { MAX_QUANTITY } from './units';

// ----------------------------------------------------------- balances table

export type StockRow = {
  id: string;
  productId: string;
  productCode: string;
  productName: string;
  location: string;
  locationType: string;
  qty: number;
  packSize: number;
  baseUnit: BaseUnit;
  /** Cost per base unit, in cents. */
  cost: number;
  /** qty * cost, in cents. */
  value: number;
  /** The level at or below which the row is low; 0 when none applies. */
  reorderLevel: number;
  low: boolean;
};

/** The product's reorder level, or the company default when the product has none. */
export function effectiveReorderLevel(product: Pick<Product, 'reorderLevel'>, fallback: number) {
  return product.reorderLevel > 0 ? product.reorderLevel : Math.max(0, fallback);
}

/** At or below the level (and a level is set). Negative stock is always low. */
export function isLow(qty: number, level: number): boolean {
  return qty < 0 || (level > 0 && qty <= level);
}

/** Quantity times cost per unit, in cents. Throws if it cannot be held exactly. */
export function stockValue(qty: number, costCents: number): number {
  const value = qty * costCents;
  if (!Number.isSafeInteger(value)) throw new RangeError('Stock value is too large');
  return value;
}

/**
 * One row per balance, with its product, value at cost and low-stock flag.
 * A balance whose product is missing is kept (code = product id) so stock
 * never silently disappears from the page.
 */
export function buildStockRows(
  balances: readonly StockBalance[],
  products: readonly Product[],
  defaultThreshold: number,
): StockRow[] {
  const byId = new Map(products.map((product) => [product.id, product]));
  return balances.map((balance) => {
    const product = byId.get(balance.productId);
    const level = product ? effectiveReorderLevel(product, defaultThreshold) : 0;
    const cost = product?.cost ?? 0;
    return {
      id: balance.id,
      productId: balance.productId,
      productCode: product?.code ?? balance.productId,
      productName: product?.name ?? '',
      location: balance.location,
      locationType: balance.locationType,
      qty: balance.qty,
      packSize: product?.packSize ?? 1,
      baseUnit: product?.baseUnit ?? 'pcs',
      cost,
      value: stockValue(balance.qty, cost),
      reorderLevel: level,
      low: isLow(balance.qty, level),
    };
  });
}

export type StockRowFilters = { location: string; lowOnly: boolean; hideEmpty: boolean };

export function filterStockRows(rows: readonly StockRow[], filters: StockRowFilters): StockRow[] {
  return rows.filter(
    (row) =>
      (filters.location === '' || row.location === filters.location) &&
      (!filters.lowOnly || row.low) &&
      (!filters.hideEmpty || row.qty !== 0),
  );
}

export type LocationTotal = {
  location: string;
  locationType: string;
  /** Distinct products with a non-zero balance. */
  products: number;
  /** Value at cost, in cents. */
  value: number;
  lowCount: number;
};

/** Totals per location of the given rows, largest value first. */
export function totalsByLocation(rows: readonly StockRow[]): LocationTotal[] {
  const totals = new Map<string, LocationTotal>();
  for (const row of rows) {
    const total = totals.get(row.location) ?? {
      location: row.location,
      locationType: row.locationType,
      products: 0,
      value: 0,
      lowCount: 0,
    };
    if (row.qty !== 0) total.products += 1;
    total.value += row.value;
    if (row.low) total.lowCount += 1;
    totals.set(row.location, total);
  }
  return [...totals.values()].sort(
    (a, b) => b.value - a.value || a.location.localeCompare(b.location),
  );
}

// ------------------------------------------------------------- adjustments

export const ADJUSTMENT_KINDS = ['increase', 'decrease', 'opening'] as const;
export type AdjustmentKind = (typeof ADJUSTMENT_KINDS)[number];

export const REASON_MAX = 300;

export const adjustmentSchema = z.object({
  kind: z.enum(ADJUSTMENT_KINDS, { error: 'stock.error.required' }),
  location: z.string({ error: 'stock.error.location' }).refine(
    (value) => {
      const parsed = parseLocation(value);
      return parsed !== null && parsed.kind !== 'customer';
    },
    { error: 'stock.error.location' },
  ),
  productId: z.string({ error: 'stock.error.product' }).min(1, { error: 'stock.error.product' }),
  /** In base units. */
  quantity: z
    .number({ error: 'stock.error.quantity' })
    .int({ error: 'stock.error.quantity' })
    .min(1, { error: 'stock.error.quantity' })
    .max(MAX_QUANTITY, { error: 'stock.error.quantity' }),
  reason: z
    .string({ error: 'stock.error.reason' })
    .trim()
    .min(1, { error: 'stock.error.reason' })
    .max(REASON_MAX, { error: 'stock.error.reasonLong' }),
});

export type AdjustmentValues = z.infer<typeof adjustmentSchema>;

export function emptyAdjustment(): AdjustmentValues {
  return { kind: 'increase', location: '', productId: '', quantity: 0, reason: '' };
}

/** The fields of the movement an adjustment form posts (without who and when). */
export type ManualMovement = {
  type: 'adjustment' | 'opening';
  productId: string;
  qty: number;
  fromLocation: string | null;
  toLocation: string | null;
  note: string;
};

export function toManualMovement(values: AdjustmentValues): ManualMovement {
  const base = { productId: values.productId, qty: values.quantity, note: values.reason.trim() };
  if (values.kind === 'decrease') {
    return { ...base, type: 'adjustment', fromLocation: values.location, toLocation: null };
  }
  return {
    ...base,
    type: values.kind === 'opening' ? 'opening' : 'adjustment',
    fromLocation: null,
    toLocation: values.location,
  };
}

/** The distributor a location belongs to, for read scoping: dist_{id} and ret_{id} name it; a store has none. */
export function distributorOfLocation(location: string, vehicleDistributor: string): string | null {
  const parsed = parseLocation(location);
  if (!parsed) return null;
  if (parsed.kind === 'distributor' || parsed.kind === 'returns') return parsed.id;
  if (parsed.kind === 'vehicle') return vehicleDistributor === '' ? null : vehicleDistributor;
  return null;
}

// -------------------------------------------------------- movement history

export const MOVEMENT_TYPES = [
  'grn_out',
  'grn_in',
  'load',
  'unload',
  'sale',
  'return',
  'damage',
  'writeoff',
  'adjustment',
  'opening',
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

export function isMovementType(value: string): value is MovementType {
  return (MOVEMENT_TYPES as readonly string[]).includes(value);
}

export type MovementFilters = {
  productId: string;
  location: string;
  type: string;
  /** Inclusive YYYY-MM-DD (Asia/Colombo); empty for open. */
  from: string;
  to: string;
  rejectedOnly: boolean;
};

export const NO_MOVEMENT_FILTERS: MovementFilters = {
  productId: '',
  location: '',
  type: '',
  from: '',
  to: '',
  rejectedOnly: false,
};

/** The instants a date range covers: from the start of `from` to the end of `to`. */
export function dateBounds(from: string, to: string): { start: Date | null; end: Date | null } {
  return {
    start: from === '' ? null : startOfDayColombo(from),
    end: to === '' ? null : endOfDayColombo(to),
  };
}

/**
 * The movements that match every filter. The date range, and the product when
 * set, are also applied by the query; this applies all of them again so the
 * list is right however it was loaded.
 */
export function filterMovements(
  movements: readonly StockMovement[],
  filters: MovementFilters,
  rejectedIds: ReadonlySet<string>,
): StockMovement[] {
  const { start, end } = dateBounds(filters.from, filters.to);
  return movements.filter((movement) => {
    if (filters.productId !== '' && movement.productId !== filters.productId) return false;
    if (filters.type !== '' && movement.type !== filters.type) return false;
    if (
      filters.location !== '' &&
      movement.fromLocation !== filters.location &&
      movement.toLocation !== filters.location
    ) {
      return false;
    }
    if (filters.rejectedOnly && !rejectedIds.has(movement.id)) return false;
    const at = movement.createdAt?.getTime();
    if (start && (at === undefined || at < start.getTime())) return false;
    if (end && (at === undefined || at > end.getTime())) return false;
    return true;
  });
}

/**
 * The signed change a movement makes to one location: negative where stock
 * leaves it, positive where stock arrives, 0 for a location it does not touch.
 */
export function changeAt(movement: StockMovement, location: string): number {
  let change = 0;
  if (movement.toLocation === location) change += movement.qty;
  if (movement.fromLocation === location) change -= movement.qty;
  return change;
}

/**
 * The page of the document a movement came from, or null when it has none
 * (manual adjustments, opening stock imports). Each module owns its detail
 * route; this is the one place that names them.
 */
export function referencePath(refType: string, refId: string): string | null {
  if (refId === '') return null;
  const id = encodeURIComponent(refId);
  switch (refType) {
    case 'grn':
      return `/grn/${id}`;
    case 'order':
      return `/orders/${id}`;
    case 'invoice':
      return `/invoices/${id}`;
    case 'load':
      return `/loads/${id}`;
    default:
      return null;
  }
}
