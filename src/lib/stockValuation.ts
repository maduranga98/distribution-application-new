/**
 * Stock valuation at a date: pure logic over movements.
 *
 * The quantity of a product is the sum of every movement up to the end of the
 * chosen day: stock arriving at a counted location adds, stock leaving it
 * subtracts. Movements the stock function refused never changed a balance and
 * are left out. Value is quantity times the product's current cost per base
 * unit, in integer LKR cents (movements do not store a cost).
 */

import { stockValue } from './stock';
import { parseLocation } from './stockLocations';

export type ValuationMovement = {
  id: string;
  productId: string;
  qty: number;
  fromLocation: string | null;
  toLocation: string | null;
};

/** Whose stock to value: the whole company, or one distributor's own stock. */
export type ValuationScope = { kind: 'company' } | { kind: 'distributor'; distributorId: string };

/**
 * Whether a location's stock belongs in the valuation. The company counts every
 * place stock is kept, goods in transit included. A distributor counts its
 * warehouse, its returns area and its vehicles (a movement carries the
 * distributor, so only its own vehicles reach this far).
 */
export function inScope(location: string | null, scope: ValuationScope): boolean {
  const parsed = parseLocation(location);
  if (!parsed || parsed.kind === 'customer') return false;
  if (scope.kind === 'company') return true;
  switch (parsed.kind) {
    case 'distributor':
    case 'returns':
      return parsed.id === scope.distributorId;
    case 'vehicle':
      return true;
    default:
      return false;
  }
}

/** Net quantity per product over the movements, for the scope. */
export function quantitiesAt(
  movements: readonly ValuationMovement[],
  scope: ValuationScope,
  rejected: ReadonlySet<string> = new Set(),
): Map<string, number> {
  const totals = new Map<string, number>();
  for (const movement of movements) {
    if (rejected.has(movement.id)) continue;
    let change = 0;
    if (inScope(movement.toLocation, scope)) change += movement.qty;
    if (inScope(movement.fromLocation, scope)) change -= movement.qty;
    if (change !== 0)
      totals.set(movement.productId, (totals.get(movement.productId) ?? 0) + change);
  }
  return totals;
}

export type ValuationProduct = {
  id: string;
  code: string;
  name: string;
  categoryId: string;
  cost: number;
};

export type ValuationRow = {
  id: string;
  code: string;
  name: string;
  categoryId: string;
  categoryName: string;
  qty: number;
  /** Cost per base unit, in cents. */
  cost: number;
  /** qty * cost, in cents. */
  value: number;
};

/** One row per product with a non-zero quantity, ordered by category then name. */
export function valuationRows(
  quantities: ReadonlyMap<string, number>,
  products: readonly ValuationProduct[],
  categoryNames: ReadonlyMap<string, string>,
  noCategory: string,
): ValuationRow[] {
  const byId = new Map(products.map((product) => [product.id, product]));
  const rows: ValuationRow[] = [];
  for (const [productId, qty] of quantities) {
    if (qty === 0) continue;
    const product = byId.get(productId);
    const cost = product?.cost ?? 0;
    const categoryId = product?.categoryId ?? '';
    rows.push({
      id: productId,
      code: product?.code ?? productId,
      name: product?.name ?? '',
      categoryId,
      categoryName: categoryNames.get(categoryId) ?? noCategory,
      qty,
      cost,
      value: stockValue(qty, cost),
    });
  }
  return rows.sort(
    (a, b) => a.categoryName.localeCompare(b.categoryName) || a.name.localeCompare(b.name),
  );
}

export type CategoryRow = {
  id: string;
  categoryName: string;
  products: number;
  qty: number;
  value: number;
};

/** The same rows added up per category. */
export function groupByCategory(rows: readonly ValuationRow[]): CategoryRow[] {
  const groups = new Map<string, CategoryRow>();
  for (const row of rows) {
    const group = groups.get(row.categoryId) ?? {
      id: row.categoryId || 'none',
      categoryName: row.categoryName,
      products: 0,
      qty: 0,
      value: 0,
    };
    group.products += 1;
    group.qty += row.qty;
    group.value += row.value;
    groups.set(row.categoryId, group);
  }
  return [...groups.values()].sort((a, b) => a.categoryName.localeCompare(b.categoryName));
}
