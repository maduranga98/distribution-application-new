import { describe, expect, it } from 'vitest';
import { t, type MessageKey } from './i18n';
import { parseProduct } from './products';
import { parseStockBalance, parseStockMovement } from './productHistory';
import {
  adjustmentKindsFor,
  adjustmentSchema,
  buildStockRows,
  changeAt,
  dateBounds,
  distributorOfLocation,
  effectiveReorderLevel,
  filterMovements,
  filterStockRows,
  isLow,
  isLossType,
  isMovementType,
  lossByMonth,
  negativeLocations,
  MOVEMENT_TYPES,
  NO_MOVEMENT_FILTERS,
  referencePath,
  stockValue,
  toManualMovement,
  totalsByLocation,
  stockOwnerOf,
} from './stock';

const tea = parseProduct('p1', {
  code: 'TEA',
  name: 'Tea',
  cost: 25_000,
  reorderLevel: 20,
  packSize: 24,
});
const rice = parseProduct('p2', { code: 'RICE', name: 'Rice', cost: 10_000, reorderLevel: 0 });

function balance(id: string, location: string, productId: string, qty: number) {
  return parseStockBalance(id, {
    productId,
    location,
    locationType: location.startsWith('store_') ? 'store' : 'vehicle',
    qty,
  });
}

describe('stock value and low stock', () => {
  it('multiplies quantity by cost in integer cents', () => {
    expect(stockValue(53, 25_000)).toBe(1_325_000);
    expect(stockValue(-2, 100)).toBe(-200);
    expect(() => stockValue(Number.MAX_SAFE_INTEGER, 2)).toThrow(RangeError);
  });

  it('uses the product level, or the company default when the product has none', () => {
    expect(effectiveReorderLevel(tea, 10)).toBe(20);
    expect(effectiveReorderLevel(rice, 10)).toBe(10);
    expect(effectiveReorderLevel(rice, 0)).toBe(0);
  });

  it('is low at or below the level, and always when negative', () => {
    expect(isLow(20, 20)).toBe(true);
    expect(isLow(21, 20)).toBe(false);
    expect(isLow(0, 0)).toBe(false);
    expect(isLow(-1, 0)).toBe(true);
  });
});

describe('buildStockRows', () => {
  const balances = [
    balance('a', 'store_s1', 'p1', 15),
    balance('b', 'store_s1', 'p2', 500),
    balance('c', 'v1', 'p1', 30),
    balance('d', 'store_s1', 'gone', 4),
  ];
  const rows = buildStockRows(balances, [tea, rice], 10);

  it('joins products, values rows at cost and flags low stock', () => {
    const a = rows.find((r) => r.id === 'a');
    expect(a).toMatchObject({ productCode: 'TEA', value: 375_000, reorderLevel: 20, low: true });
    expect(rows.find((r) => r.id === 'b')).toMatchObject({ value: 5_000_000, low: false });
    expect(rows.find((r) => r.id === 'c')?.low).toBe(false);
  });

  it('keeps a balance whose product is missing', () => {
    expect(rows.find((r) => r.id === 'd')).toMatchObject({
      productCode: 'gone',
      productName: '',
      value: 0,
      low: false,
    });
  });

  it('filters by location, low stock and empty rows', () => {
    const all = { location: '', lowOnly: false, hideEmpty: false };
    expect(filterStockRows(rows, all)).toHaveLength(4);
    expect(filterStockRows(rows, { ...all, location: 'v1' })).toHaveLength(1);
    expect(filterStockRows(rows, { ...all, lowOnly: true }).map((r) => r.id)).toEqual(['a']);
    const withZero = [...rows, ...buildStockRows([balance('z', 'v1', 'p2', 0)], [rice], 10)];
    expect(filterStockRows(withZero, { ...all, hideEmpty: true })).toHaveLength(4);
  });

  it('totals value, products and low lines per location', () => {
    const totals = totalsByLocation(rows);
    expect(totals.map((t) => t.location)).toEqual(['store_s1', 'v1']);
    expect(totals[0]).toMatchObject({ value: 5_375_000, products: 3, lowCount: 1 });
    expect(totals[1]).toMatchObject({ value: 750_000, products: 1, lowCount: 0 });
  });
});

describe('adjustments', () => {
  const valid = {
    kind: 'increase' as const,
    location: 'store_s1',
    productId: 'p1',
    quantity: 5,
    reason: '  Count correction ',
  };

  it('requires a reason, a product, a real location and a whole quantity', () => {
    expect(adjustmentSchema.safeParse(valid).success).toBe(true);
    expect(adjustmentSchema.safeParse({ ...valid, reason: '   ' }).success).toBe(false);
    expect(adjustmentSchema.safeParse({ ...valid, reason: 'x'.repeat(301) }).success).toBe(false);
    expect(adjustmentSchema.safeParse({ ...valid, productId: '' }).success).toBe(false);
    expect(adjustmentSchema.safeParse({ ...valid, location: '' }).success).toBe(false);
    expect(adjustmentSchema.safeParse({ ...valid, location: 'cust_c1' }).success).toBe(false);
    expect(adjustmentSchema.safeParse({ ...valid, quantity: 0 }).success).toBe(false);
    expect(adjustmentSchema.safeParse({ ...valid, quantity: 1.5 }).success).toBe(false);
    expect(adjustmentSchema.safeParse({ ...valid, kind: 'gift' }).success).toBe(false);
  });

  it('turns each kind into the right movement', () => {
    expect(toManualMovement(valid)).toEqual({
      type: 'adjustment',
      productId: 'p1',
      qty: 5,
      fromLocation: null,
      toLocation: 'store_s1',
      note: 'Count correction',
    });
    expect(toManualMovement({ ...valid, kind: 'decrease' })).toMatchObject({
      type: 'adjustment',
      fromLocation: 'store_s1',
      toLocation: null,
    });
    expect(toManualMovement({ ...valid, kind: 'opening' })).toMatchObject({
      type: 'opening',
      fromLocation: null,
      toLocation: 'store_s1',
    });
  });

  it('scopes a movement to the distributor of its location', () => {
    expect(distributorOfLocation('store_s1', '')).toBeNull();
    expect(distributorOfLocation('dist_d1', '')).toBe('d1');
    expect(distributorOfLocation('v1', 'd2')).toBe('d2');
    expect(distributorOfLocation('v1', '')).toBeNull();
    expect(distributorOfLocation('ret_d1', '')).toBe('d1');
  });
});

describe('movement types', () => {
  it('keeps the nine existing types and adds writeoff and production', () => {
    expect(MOVEMENT_TYPES).toEqual([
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
      'production',
      'purchase',
      'purchase_cancel',
    ]);
    expect(isMovementType('writeoff')).toBe(true);
    expect(isMovementType('gift')).toBe(false);
  });

  it('has an English label for every type', () => {
    for (const type of MOVEMENT_TYPES) {
      expect(t(`stock.type.${type}` as MessageKey)).not.toBe(`stock.type.${type}`);
    }
  });
});

describe('movement history', () => {
  const at = (iso: string) => ({ toDate: () => new Date(iso) });
  const movements = [
    parseStockMovement('m1', {
      type: 'load',
      productId: 'p1',
      qty: 10,
      fromLocation: 'store_s1',
      toLocation: 'v1',
      createdAt: at('2026-12-01T06:00:00Z'),
    }),
    parseStockMovement('m2', {
      type: 'sale',
      productId: 'p2',
      qty: 3,
      fromLocation: 'v1',
      toLocation: 'cust_c1',
      createdAt: at('2026-12-05T06:00:00Z'),
    }),
    parseStockMovement('m3', {
      type: 'opening',
      productId: 'p1',
      qty: 50,
      toLocation: 'store_s1',
      createdAt: at('2026-12-09T06:00:00Z'),
    }),
  ];
  const none = new Set<string>();
  const ids = (found: typeof movements) => found.map((m) => m.id);

  it('filters by product, type and location (either side)', () => {
    expect(
      ids(filterMovements(movements, { ...NO_MOVEMENT_FILTERS, productId: 'p1' }, none)),
    ).toEqual(['m1', 'm3']);
    expect(ids(filterMovements(movements, { ...NO_MOVEMENT_FILTERS, type: 'sale' }, none))).toEqual(
      ['m2'],
    );
    expect(
      ids(filterMovements(movements, { ...NO_MOVEMENT_FILTERS, location: 'v1' }, none)),
    ).toEqual(['m1', 'm2']);
    expect(
      ids(filterMovements(movements, { ...NO_MOVEMENT_FILTERS, location: 'store_s1' }, none)),
    ).toEqual(['m1', 'm3']);
  });

  it('filters by an inclusive date range in Colombo time', () => {
    const range = { ...NO_MOVEMENT_FILTERS, from: '2026-12-02', to: '2026-12-05' };
    expect(ids(filterMovements(movements, range, none))).toEqual(['m2']);
    const open = { ...NO_MOVEMENT_FILTERS, from: '2026-12-05' };
    expect(ids(filterMovements(movements, open, none))).toEqual(['m2', 'm3']);
    expect(dateBounds('', '')).toEqual({ start: null, end: null });
  });

  it('filters to rejected movements', () => {
    const rejected = new Set(['m2']);
    expect(
      ids(filterMovements(movements, { ...NO_MOVEMENT_FILTERS, rejectedOnly: true }, rejected)),
    ).toEqual(['m2']);
  });

  it('reports the signed change at each end of a movement', () => {
    const load = movements[0];
    if (!load) throw new Error('missing');
    expect(changeAt(load, 'store_s1')).toBe(-10);
    expect(changeAt(load, 'v1')).toBe(10);
    expect(changeAt(load, 'elsewhere')).toBe(0);
  });
});

describe('referencePath', () => {
  it('links documents that have a page', () => {
    expect(referencePath('grn', 'g1')).toBe('/grn/g1');
    expect(referencePath('order', 'o1')).toBe('/orders/o1');
    expect(referencePath('invoice', 'i 1')).toBe('/invoices/i%201');
  });

  it('has no link for manual movements, imports and empty ids', () => {
    expect(referencePath('manual', '')).toBeNull();
    expect(referencePath('import', 'abc')).toBeNull();
    expect(referencePath('grn', '')).toBeNull();
  });
});

describe('adjustments by role', () => {
  it('offers a distributor adjustment, damage and write-off, never opening stock', () => {
    expect(adjustmentKindsFor('distributor')).toEqual([
      'increase',
      'decrease',
      'damage',
      'writeoff',
    ]);
  });

  it('offers owner, manager and store adjustment and opening stock', () => {
    for (const role of ['owner', 'manager', 'store'] as const) {
      expect(adjustmentKindsFor(role)).toEqual(['increase', 'decrease', 'opening']);
    }
  });

  const base = { location: 'dist_d1', productId: 'p1', quantity: 3, reason: ' Water damage ' };

  it('turns damage and write-off into a movement out of the location', () => {
    for (const kind of ['damage', 'writeoff'] as const) {
      expect(toManualMovement({ ...base, kind })).toEqual({
        type: kind,
        productId: 'p1',
        qty: 3,
        fromLocation: 'dist_d1',
        toLocation: null,
        note: 'Water damage',
      });
    }
  });

  it('carries the photo path only when there is one', () => {
    const path = 'companies/co/stockPhotos/d1/a.webp';
    expect(toManualMovement({ ...base, kind: 'damage' }, path).photoPath).toBe(path);
    expect('photoPath' in toManualMovement({ ...base, kind: 'damage' })).toBe(false);
    expect('photoPath' in toManualMovement({ ...base, kind: 'damage' }, '')).toBe(false);
  });

  it('validates the new kinds and still requires a reason', () => {
    expect(adjustmentSchema.safeParse({ ...base, kind: 'writeoff' }).success).toBe(true);
    expect(adjustmentSchema.safeParse({ ...base, kind: 'damage', reason: '  ' }).success).toBe(
      false,
    );
  });
});

describe('damaged and expired register', () => {
  const at = (id: string, type: string, productId: string, qty: number, iso: string) =>
    parseStockMovement(id, { type, productId, qty, createdAt: new Date(iso) });
  const movements = [
    at('a', 'damage', 'p1', 4, '2026-12-05T04:00:00Z'),
    at('b', 'writeoff', 'p2', 10, '2026-12-20T04:00:00Z'),
    at('c', 'writeoff', 'p1', 1, '2026-11-02T04:00:00Z'),
    at('d', 'sale', 'p1', 50, '2026-12-06T04:00:00Z'),
    at('e', 'damage', 'p1', 2, '2026-12-07T04:00:00Z'),
  ];
  const cost = (id: string) => (id === 'p1' ? 100 : 30);

  it('knows the loss types', () => {
    expect(isLossType('damage')).toBe(true);
    expect(isLossType('writeoff')).toBe(true);
    expect(isLossType('sale')).toBe(false);
  });

  it('filters the register to damage and write-off', () => {
    const rows = filterMovements(
      movements,
      { ...NO_MOVEMENT_FILTERS, registerOnly: true },
      new Set(),
    );
    expect(rows.map((m) => m.id)).toEqual(['a', 'b', 'c', 'e']);
  });

  it('adds up loss per month at cost, newest month first, ignoring sales', () => {
    expect(lossByMonth(movements, cost)).toEqual([
      { month: '2026-12', count: 3, qty: 16, value: 4 * 100 + 10 * 30 + 2 * 100 },
      { month: '2026-11', count: 1, qty: 1, value: 100 },
    ]);
  });

  it('leaves out movements the function refused', () => {
    const months = lossByMonth(movements, cost, new Set(['b', 'e']));
    expect(months[0]).toEqual({ month: '2026-12', count: 1, qty: 4, value: 400 });
  });

  it('puts a movement just after midnight in Colombo in the right month', () => {
    // 2026-11-30T19:00Z is 2026-12-01 00:30 in Colombo.
    const edge = at('z', 'damage', 'p1', 1, '2026-11-30T19:00:00Z');
    expect(lossByMonth([edge], cost)[0]?.month).toBe('2026-12');
  });
});

describe('negative stock', () => {
  it('lists each location with a negative balance, the worst first', () => {
    const rows = buildStockRows(
      [
        parseStockBalance('dist_d1_p1', {
          productId: 'p1',
          location: 'dist_d1',
          locationType: 'distributor',
          qty: -3,
        }),
        parseStockBalance('dist_d1_p2', {
          productId: 'p2',
          location: 'dist_d1',
          locationType: 'distributor',
          qty: -2,
        }),
        parseStockBalance('v1_p1', {
          productId: 'p1',
          location: 'v1',
          locationType: 'vehicle',
          qty: -9,
        }),
        parseStockBalance('store_s1_p1', {
          productId: 'p1',
          location: 'store_s1',
          locationType: 'store',
          qty: 5,
        }),
      ],
      [tea],
      10,
    );
    expect(negativeLocations(rows)).toEqual([
      { location: 'v1', locationType: 'vehicle', products: 1, shortBy: 9 },
      { location: 'dist_d1', locationType: 'distributor', products: 2, shortBy: 5 },
    ]);
  });

  it('is empty when nothing is below zero', () => {
    expect(negativeLocations([])).toEqual([]);
  });
});

describe('stockOwnerOf', () => {
  it('counts only stores as the company stock when it has distributors', () => {
    expect(stockOwnerOf('store_s1', 'principal')).toBe('company');
    for (const location of ['dist_d1', 'ret_d1', 'transit_g1', 'v1']) {
      expect(stockOwnerOf(location, 'principal')).toBe('distributors');
    }
  });

  it('counts everything as the company stock in direct mode', () => {
    expect(stockOwnerOf('dist_self', 'direct')).toBe('company');
    expect(stockOwnerOf('v1', 'direct')).toBe('company');
  });
});
