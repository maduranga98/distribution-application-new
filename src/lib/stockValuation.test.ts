import { describe, expect, it } from 'vitest';
import {
  groupByCategory,
  inScope,
  quantitiesAt,
  valuationRows,
  type ValuationMovement,
} from './stockValuation';

const mv = (
  id: string,
  productId: string,
  qty: number,
  fromLocation: string | null,
  toLocation: string | null,
): ValuationMovement => ({ id, productId, qty, fromLocation, toLocation });

const company = { kind: 'company' } as const;
const d1 = { kind: 'distributor', distributorId: 'd1' } as const;

describe('inScope', () => {
  it('counts every tracked place for the company, never a customer or the outside', () => {
    for (const place of ['store_s1', 'dist_d1', 'transit_g1', 'ret_d1', 'veh1']) {
      expect(inScope(place, company)).toBe(true);
    }
    expect(inScope('cust_c1', company)).toBe(false);
    expect(inScope(null, company)).toBe(false);
  });

  it('counts only a distributor’s own warehouse, returns area and vehicles', () => {
    expect(inScope('dist_d1', d1)).toBe(true);
    expect(inScope('ret_d1', d1)).toBe(true);
    expect(inScope('veh1', d1)).toBe(true);
    expect(inScope('dist_d2', d1)).toBe(false);
    expect(inScope('ret_d2', d1)).toBe(false);
    expect(inScope('store_s1', d1)).toBe(false);
    expect(inScope('transit_g1', d1)).toBe(false);
  });
});

describe('quantitiesAt', () => {
  const movements = [
    mv('m1', 'p1', 100, null, 'store_s1'), // opening stock
    mv('m2', 'p1', 40, 'store_s1', 'transit_g1'), // GRN out: still the company's
    mv('m3', 'p1', 40, 'transit_g1', 'dist_d1'), // GRN in
    mv('m4', 'p1', 5, 'dist_d1', 'cust_c1'), // sale leaves the system
    mv('m5', 'p1', 2, 'dist_d1', null), // write-off
    mv('m6', 'p2', 9, null, 'store_s1'),
  ];

  it('values the company over all tracked places', () => {
    const totals = quantitiesAt(movements, company);
    expect(totals.get('p1')).toBe(100 - 5 - 2);
    expect(totals.get('p2')).toBe(9);
  });

  it('values a distributor over its own places only', () => {
    expect(quantitiesAt(movements, d1).get('p1')).toBe(40 - 5 - 2);
    expect(quantitiesAt(movements, d1).has('p2')).toBe(false);
  });

  it('leaves out movements the stock function refused', () => {
    expect(quantitiesAt(movements, company, new Set(['m5'])).get('p1')).toBe(95);
  });

  it('moving stock between two counted places changes nothing for the company', () => {
    const moved = [mv('a', 'p1', 10, null, 'store_s1'), mv('b', 'p1', 4, 'store_s1', 'dist_d1')];
    expect(quantitiesAt(moved, company).get('p1')).toBe(10);
  });
});

describe('valuationRows and groupByCategory', () => {
  const products = [
    { id: 'p1', code: 'A1', name: 'Soap', categoryId: 'c1', cost: 250 },
    { id: 'p2', code: 'B1', name: 'Tea', categoryId: 'c2', cost: 1000 },
    { id: 'p3', code: 'C1', name: 'Rice', categoryId: '', cost: 100 },
  ];
  const names = new Map([
    ['c1', 'Home'],
    ['c2', 'Grocery'],
  ]);
  const quantities = new Map([
    ['p1', 10],
    ['p2', 3],
    ['p3', 0],
    ['gone', 4],
  ]);

  it('values at cost, drops zero quantities and keeps unknown products', () => {
    const rows = valuationRows(quantities, products, names, 'No category');
    // Ordered by category name: Grocery, Home, then the product with no known category.
    expect(rows.map((row) => [row.id, row.value])).toEqual([
      ['p2', 3000],
      ['p1', 2500],
      ['gone', 0],
    ]);
  });

  it('adds rows up per category', () => {
    const rows = valuationRows(quantities, products, names, 'No category');
    const groups = groupByCategory(rows);
    expect(groups.find((g) => g.categoryName === 'Grocery')?.value).toBe(3000);
    expect(groups.find((g) => g.categoryName === 'Home')?.value).toBe(2500);
    expect(groups.reduce((sum, g) => sum + g.value, 0)).toBe(5500);
  });
});
