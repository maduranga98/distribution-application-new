import { describe, expect, it } from 'vitest';
import {
  BATCH_WRITE_LIMIT,
  IMPORT_FIELDS,
  IMPORT_HEADERS,
  MAX_IMPORT_ROWS,
  chunkByWrites,
  committableRows,
  isPendingId,
  parseUnit,
  planImport,
  readImportMatrix,
  templateSheets,
  writesForRow,
  type ImportRow,
  type PlanContext,
} from './productImport';
import { parseCatalogItem } from './catalog';
import { parseProduct } from './products';

const HEADERS = IMPORT_FIELDS.map((field) => IMPORT_HEADERS[field]);

function matrix(...rows: unknown[][]): unknown[][] {
  return [HEADERS, ...rows];
}

function row(
  cells: Partial<Record<(typeof IMPORT_FIELDS)[number], string>>,
  rowNumber = 2,
): ImportRow {
  return {
    rowNumber,
    cells: Object.fromEntries(IMPORT_FIELDS.map((f) => [f, cells[f] ?? ''])) as ImportRow['cells'],
  };
}

const NEW_TEA = {
  code: 'tea-1',
  name: 'Tea 100g',
  category: 'Tea',
  companyPrice: '10',
  distributorPrice: '11',
  mrp: '12',
};

const context: PlanContext = {
  products: [
    parseProduct('p1', {
      code: 'COF-1',
      name: 'Coffee',
      categoryId: 'c1',
      brandId: 'b1',
      barcode: '4006381333931',
      cost: 800,
      companyPrice: 1000,
      distributorPrice: 1100,
      mrp: 1200,
    }),
  ],
  categories: [
    parseCatalogItem('c1', { name: 'Beverages', active: true }),
    parseCatalogItem('c2', { name: 'Old', active: false }),
  ],
  brands: [parseCatalogItem('b1', { name: 'Acme', active: true })],
};

describe('readImportMatrix', () => {
  it('maps headings in any order and ignores case and punctuation', () => {
    const result = readImportMatrix([
      ['company price (lkr)', 'CODE', 'name'],
      ['10', 'a-1', 'Tea'],
    ]);
    expect(result.ok && result.rows[0]?.cells).toMatchObject({
      code: 'a-1',
      name: 'Tea',
      companyPrice: '10',
    });
  });

  it('needs a code column', () => {
    expect(readImportMatrix([['Name'], ['Tea']])).toEqual({
      ok: false,
      reason: 'missingColumns',
      missing: ['code'],
    });
  });

  it('skips blank rows and numbers rows as in the sheet', () => {
    const result = readImportMatrix(matrix([], ['A1', 'One'], ['', ''], ['A2', 'Two']));
    expect(result.ok && result.rows.map((r) => r.rowNumber)).toEqual([3, 5]);
  });

  it('reports an empty sheet and too many rows', () => {
    expect(readImportMatrix([])).toMatchObject({ ok: false, reason: 'empty' });
    const many = matrix(...Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => [`C${i}`]));
    expect(readImportMatrix(many)).toMatchObject({ ok: false, reason: 'tooManyRows' });
  });

  it('reads numeric cells as text', () => {
    const result = readImportMatrix([
      ['Code', 'Barcode'],
      ['A', 4006381333931],
    ]);
    expect(result.ok && result.rows[0]?.cells.barcode).toBe('4006381333931');
  });
});

describe('templateSheets', () => {
  it('has the headings and a guide covering every column', () => {
    const [products, guide] = templateSheets();
    expect(products?.rows[0]).toEqual(HEADERS);
    expect(guide?.rows.length).toBeGreaterThan(IMPORT_FIELDS.length);
  });
});

describe('parseUnit', () => {
  it('accepts units and common spellings', () => {
    expect(parseUnit('PCS')).toBe('pcs');
    expect(parseUnit('Litre')).toBe('l');
    expect(parseUnit('units')).toBe('pcs');
    expect(parseUnit('ml')).toBe('ml');
    expect(parseUnit('furlong')).toBeNull();
  });
});

describe('planImport: creating', () => {
  it('creates a valid new product and converts rupees to cents', () => {
    const plan = planImport([row(NEW_TEA)], context);
    const planned = plan.rows[0];
    expect(planned?.action).toBe('create');
    expect(planned?.values).toMatchObject({
      code: 'TEA-1',
      companyPrice: 1000,
      distributorPrice: 1100,
      mrp: 1200,
      cost: 0,
      packSize: 1,
      vatApplicable: true,
      active: true,
    });
    expect(planned?.priceChanged).toBe(true);
  });

  it('plans a new category and brand once, from rows it will write', () => {
    const plan = planImport(
      [
        row(NEW_TEA),
        row({ ...NEW_TEA, code: 'tea-2', category: 'tea', brand: 'Zest' }, 3),
        row({ ...NEW_TEA, code: 'bad', category: 'Ghost', companyPrice: '-1' }, 4),
      ],
      context,
    );
    expect(plan.newCategories).toEqual(['Tea']);
    expect(plan.newBrands).toEqual(['Zest']);
    expect(isPendingId(plan.rows[0]?.values?.categoryId ?? '')).toBe(true);
    expect(plan.rows[0]?.values?.categoryId).toBe(plan.rows[1]?.values?.categoryId);
  });

  it('uses an existing category and brand by name, ignoring case', () => {
    const plan = planImport([row({ ...NEW_TEA, category: 'beverages', brand: 'ACME' })], context);
    expect(plan.rows[0]?.values).toMatchObject({ categoryId: 'c1', brandId: 'b1' });
    expect(plan.newCategories).toEqual([]);
  });

  it('requires the selling prices and a category for a new product', () => {
    const plan = planImport([row({ code: 'X', name: 'X' })], context);
    const keys = plan.rows[0]?.issues.map((issue) => issue.key);
    expect(keys).toContain('products.import.error.priceRequired');
    expect(keys).toContain('products.error.categoryRequired');
  });
});

describe('planImport: validation errors', () => {
  const only = (cells: Parameters<typeof row>[0]) =>
    planImport([row({ ...NEW_TEA, ...cells })], context).rows[0];

  it('flags duplicate codes inside the file', () => {
    const plan = planImport([row(NEW_TEA), row({ ...NEW_TEA, code: 'TEA-1' }, 3)], context);
    expect(plan.rows[1]?.action).toBe('error');
    expect(plan.rows[1]?.issues[0]).toMatchObject({
      key: 'products.import.error.duplicateCode',
      params: { row: 2 },
    });
    expect(plan.counts).toEqual({ create: 1, update: 0, unchanged: 0, error: 1 });
  });

  it('flags negative prices', () => {
    const planned = only({ cost: '-5' });
    expect(planned?.action).toBe('error');
    expect(planned?.issues.map((issue) => issue.key)).toContain('products.error.negativePrice');
  });

  it('flags an MRP below a selling price', () => {
    const planned = only({ mrp: '10.50' });
    expect(planned?.issues).toContainEqual({ field: 'mrp', key: 'products.error.mrpBelowPrice' });
  });

  it('flags text where an amount is expected', () => {
    expect(only({ companyPrice: 'ten' })?.issues[0]).toMatchObject({
      field: 'companyPrice',
      key: 'products.error.number',
    });
  });

  it('flags an unknown unit, a bad pack size and a bad yes/no', () => {
    const keys = only({ baseUnit: 'furlong', packSize: '2.5', active: 'maybe' })?.issues.map(
      (issue) => issue.key,
    );
    expect(keys).toEqual(
      expect.arrayContaining([
        'products.import.error.unit',
        'products.error.integer',
        'products.import.error.yesNo',
      ]),
    );
  });

  it('flags an invalid EAN-13 and a barcode already used', () => {
    expect(only({ barcode: '4006381333932' })?.issues.map((i) => i.key)).toContain(
      'products.error.ean13',
    );
    expect(only({ barcode: '4006381333931' })?.issues[0]).toMatchObject({
      key: 'products.import.error.barcodeUsed',
      params: { code: 'COF-1' },
    });
  });

  it('flags a barcode repeated in the file', () => {
    const plan = planImport(
      [
        row({ ...NEW_TEA, barcode: 'ABC1' }),
        row({ ...NEW_TEA, code: 'other', barcode: 'ABC1' }, 3),
      ],
      context,
    );
    expect(plan.rows[1]?.issues[0]).toMatchObject({
      key: 'products.import.error.duplicateBarcode',
      params: { row: 2 },
    });
  });

  it('flags an inactive category', () => {
    expect(only({ category: 'Old' })?.issues[0]).toMatchObject({
      field: 'category',
      key: 'products.import.error.inactive',
    });
  });

  it('flags a missing code', () => {
    expect(only({ code: '' })?.action).toBe('error');
  });
});

describe('planImport: updating by code', () => {
  it('updates prices only, keeping blank cells, and marks the price change', () => {
    const plan = planImport([row({ code: 'cof-1', companyPrice: '11', mrp: '13' })], context);
    const planned = plan.rows[0];
    expect(planned?.action).toBe('update');
    expect(planned?.existingId).toBe('p1');
    expect(planned?.changedFields).toEqual(['companyPrice', 'mrp']);
    expect(planned?.priceChanged).toBe(true);
    expect(planned?.values).toMatchObject({
      name: 'Coffee',
      categoryId: 'c1',
      distributorPrice: 1100,
      companyPrice: 1100,
      mrp: 1300,
    });
  });

  it('does not require the selling prices on an update', () => {
    const plan = planImport([row({ code: 'COF-1', name: 'Coffee Roast' })], context);
    expect(plan.rows[0]?.action).toBe('update');
    expect(plan.rows[0]?.priceChanged).toBe(false);
    expect(plan.rows[0]?.changedFields).toEqual(['name']);
  });

  it('reports a row with nothing new as unchanged', () => {
    const plan = planImport(
      [row({ code: 'COF-1', companyPrice: '10.00', name: 'Coffee' })],
      context,
    );
    expect(plan.rows[0]?.action).toBe('unchanged');
    expect(committableRows(plan)).toHaveLength(0);
  });

  it('checks the merged prices, so a lower MRP alone is an error', () => {
    const plan = planImport([row({ code: 'COF-1', mrp: '9' })], context);
    expect(plan.rows[0]?.action).toBe('error');
  });

  it('can deactivate a product', () => {
    const plan = planImport([row({ code: 'COF-1', active: 'no' })], context);
    expect(plan.rows[0]?.changedFields).toEqual(['active']);
  });
});

describe('chunkByWrites', () => {
  it('keeps every batch within the write limit', () => {
    const items = Array.from({ length: 1000 }, (_, index) => ({ writes: index % 2 === 0 ? 3 : 2 }));
    const batches = chunkByWrites(items, (item) => item.writes);
    for (const batch of batches) {
      expect(batch.reduce((sum, item) => sum + item.writes, 0)).toBeLessThanOrEqual(
        BATCH_WRITE_LIMIT,
      );
    }
    expect(batches.flat()).toHaveLength(1000);
    expect(batches.length).toBeGreaterThan(5);
  });

  it('fills a batch to exactly 400 writes', () => {
    const batches = chunkByWrites(
      Array.from({ length: 401 }, () => 1),
      () => 1,
    );
    expect(batches.map((batch) => batch.length)).toEqual([400, 1]);
  });

  it('returns nothing for nothing, and never loses an oversized item', () => {
    expect(chunkByWrites([], () => 1)).toEqual([]);
    expect(chunkByWrites(['big'], () => 999)).toEqual([['big']]);
  });

  it('counts writes per planned row', () => {
    const plan = planImport([row(NEW_TEA), row({ code: 'COF-1', name: 'Coffee 2' }, 3)], context);
    expect(plan.rows.map(writesForRow)).toEqual([3, 2]);
  });
});
