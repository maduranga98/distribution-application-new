import { describe, expect, it } from 'vitest';
import {
  OPENING_HEADERS,
  committableOpening,
  openedKey,
  openingTemplateSheets,
  planOpening,
  readOpeningMatrix,
} from './openingImport';
import { parseProduct } from './products';
import { parseStore } from './stores';

const stores = [
  parseStore('s1', { name: 'Main', code: 'MAIN', active: true }),
  parseStore('s2', { name: 'Old', code: 'OLD', active: false }),
];
const products = [
  parseProduct('p1', { code: 'TEA', name: 'Tea', active: true }),
  parseProduct('p2', { code: 'OLDP', name: 'Old', active: false }),
];

function rows(...lines: string[][]) {
  const result = readOpeningMatrix([['Store code', 'Product code', 'Qty'], ...lines]);
  if (!result.ok) throw new Error('unreadable');
  return result.rows;
}

describe('readOpeningMatrix', () => {
  it('reads the template columns in any order, skipping blank rows', () => {
    const result = readOpeningMatrix([
      [],
      ['Qty', 'product', 'Store Code'],
      [5, 'tea', 'main'],
      ['', '', ''],
      ['7', 'RICE', 'MAIN'],
    ]);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows).toEqual([
      { rowNumber: 3, cells: { storeCode: 'main', productCode: 'tea', qty: '5' } },
      { rowNumber: 5, cells: { storeCode: 'MAIN', productCode: 'RICE', qty: '7' } },
    ]);
  });

  it('reports missing columns, an empty file and too many rows', () => {
    expect(
      readOpeningMatrix([
        ['Store code', 'Qty'],
        ['A', 1],
      ]),
    ).toEqual({
      ok: false,
      reason: 'missingColumns',
      missing: ['productCode'],
    });
    expect(readOpeningMatrix([])).toMatchObject({ ok: false, reason: 'empty' });
    const many = [
      ['Store code', 'Product code', 'Qty'],
      ...Array.from({ length: 5001 }, () => ['A', 'B', 1]),
    ];
    expect(readOpeningMatrix(many)).toMatchObject({ ok: false, reason: 'tooManyRows' });
  });

  it('builds a template with the three headings', () => {
    const [first] = openingTemplateSheets();
    expect(first?.rows[0]).toEqual(Object.values(OPENING_HEADERS));
  });
});

describe('planOpening', () => {
  const context = { stores, products, alreadyOpened: new Set<string>() };

  it('accepts valid rows and totals the units', () => {
    const plan = planOpening(rows(['main', 'tea', '240'], ['MAIN', 'TEA', '10']), context);
    // The second row repeats the pair of the first.
    expect(plan.valid).toBe(1);
    expect(plan.errors).toBe(1);
    expect(plan.rows[1]?.issues[0]?.key).toBe('stock.opening.error.duplicate');
    expect(plan.totalQty).toBe(240);
    expect(committableOpening(plan)).toMatchObject([{ storeId: 's1', productId: 'p1', qty: 240 }]);
  });

  it('flags unknown and inactive stores and products', () => {
    const plan = planOpening(
      rows(['NOPE', 'TEA', '1'], ['OLD', 'TEA', '1'], ['MAIN', 'NOPE', '1'], ['MAIN', 'OLDP', '1']),
      context,
    );
    expect(plan.rows.map((r) => r.issues[0]?.key)).toEqual([
      'stock.opening.error.noStore',
      'stock.opening.error.storeInactive',
      'stock.opening.error.noProduct',
      'stock.opening.error.productInactive',
    ]);
    expect(committableOpening(plan)).toEqual([]);
  });

  it.each(['0', '-3', '1.5', 'abc', '', '1e3', '2000000000'])('rejects the quantity %j', (qty) => {
    const plan = planOpening(rows(['MAIN', 'TEA', qty]), context);
    expect(plan.rows[0]?.issues.map((i) => i.key)).toContain('stock.opening.error.qty');
  });

  it('accepts a quantity with thousands separators', () => {
    const plan = planOpening(rows(['MAIN', 'TEA', '1,200']), context);
    expect(plan.rows[0]).toMatchObject({ qty: 1200, issues: [] });
  });

  it('refuses a store and product that already have opening stock', () => {
    const plan = planOpening(rows(['MAIN', 'TEA', '5']), {
      ...context,
      alreadyOpened: new Set([openedKey('store_s1', 'p1')]),
    });
    expect(plan.rows[0]?.issues[0]?.key).toBe('stock.opening.error.alreadyOpened');
    expect(plan.valid).toBe(0);
  });
});
