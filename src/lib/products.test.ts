import { describe, expect, it } from 'vitest';
import {
  auditAction,
  changedPriceFields,
  checkBarcode,
  createdValues,
  emptyProductValues,
  filterProducts,
  findConflicts,
  isValidEan13,
  parseProduct,
  productSchema,
  sortProducts,
  storedChanges,
  toStoredFields,
  type ProductFormValues,
} from './products';

function valid(extra: Partial<ProductFormValues> = {}): ProductFormValues {
  return {
    ...emptyProductValues(),
    code: 'tea-100',
    name: 'Tea 100g',
    categoryId: 'c1',
    cost: 800,
    companyPrice: 1000,
    distributorPrice: 1100,
    mrp: 1200,
    ...extra,
  };
}

function issueKeys(values: ProductFormValues): string[] {
  const result = productSchema.safeParse(values);
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe('EAN-13', () => {
  it('accepts valid check digits', () => {
    expect(isValidEan13('4006381333931')).toBe(true);
    expect(isValidEan13('5901234123457')).toBe(true);
    expect(isValidEan13('8901234567890')).toBe(true);
  });

  it('rejects a wrong check digit or length', () => {
    expect(isValidEan13('4006381333932')).toBe(false);
    expect(isValidEan13('400638133393')).toBe(false);
    expect(isValidEan13('40063813339311')).toBe(false);
    expect(isValidEan13('400638133393A')).toBe(false);
  });
});

describe('checkBarcode', () => {
  it('allows an empty barcode', () => {
    expect(checkBarcode('')).toBe('ok');
  });

  it('requires 13 digits to be a valid EAN-13', () => {
    expect(checkBarcode('4006381333931')).toBe('ok');
    expect(checkBarcode('4006381333932')).toBe('ean13');
  });

  it('accepts free text and shorter codes', () => {
    expect(checkBarcode('ABC-123_x.9/2')).toBe('ok');
    expect(checkBarcode('96385074')).toBe('ok');
    expect(checkBarcode('036000291452')).toBe('ok');
  });

  it('rejects spaces, symbols and long text', () => {
    expect(checkBarcode('has space')).toBe('format');
    expect(checkBarcode('bad#code')).toBe('format');
    expect(checkBarcode('x'.repeat(41))).toBe('format');
  });
});

describe('productSchema', () => {
  it('accepts a complete product and upper-cases the code', () => {
    const result = productSchema.safeParse(valid());
    expect(result.success).toBe(true);
    expect(result.success && result.data.code).toBe('TEA-100');
  });

  it('requires a code, a name and a category', () => {
    expect(issueKeys(valid({ code: '' }))).toContain('products.error.code');
    expect(issueKeys(valid({ name: '  ' }))).toContain('products.error.required');
    expect(issueKeys(valid({ categoryId: '' }))).toContain('products.error.categoryRequired');
  });

  it('rejects codes with spaces or symbols', () => {
    expect(issueKeys(valid({ code: 'A B' }))).toContain('products.error.code');
    expect(issueKeys(valid({ code: 'A#1' }))).toContain('products.error.code');
  });

  it('rejects negative prices', () => {
    expect(issueKeys(valid({ cost: -1 }))).toContain('products.error.negativePrice');
    expect(issueKeys(valid({ companyPrice: -100 }))).toContain('products.error.negativePrice');
  });

  it('rejects an MRP below a selling price, and accepts one equal to it', () => {
    expect(issueKeys(valid({ mrp: 1099 }))).toContain('products.error.mrpBelowPrice');
    expect(issueKeys(valid({ mrp: 1000, distributorPrice: 1000 }))).toEqual([]);
  });

  it('rejects fractional cents', () => {
    expect(issueKeys(valid({ companyPrice: 10.5 }))).toContain('products.error.number');
  });

  it('checks the pack size and reorder level', () => {
    expect(issueKeys(valid({ packSize: 0 }))).toContain('products.error.packSize');
    expect(issueKeys(valid({ packSize: 2.5 }))).toContain('products.error.integer');
    expect(issueKeys(valid({ reorderLevel: -1 }))).toContain('products.error.reorder');
    expect(issueKeys(valid({ packSize: 24, reorderLevel: 48 }))).toEqual([]);
  });

  it('checks the barcode', () => {
    expect(issueKeys(valid({ barcode: '4006381333932' }))).toContain('products.error.ean13');
    expect(issueKeys(valid({ barcode: 'no spaces' }))).toContain('products.error.barcode');
    expect(issueKeys(valid({ barcode: '4006381333931' }))).toEqual([]);
  });
});

describe('parseProduct', () => {
  it('reads a document tolerantly', () => {
    const product = parseProduct('p1', { code: 'A', name: 'A', packSize: 0, baseUnit: 'furlong' });
    expect(product.packSize).toBe(1);
    expect(product.baseUnit).toBe('pcs');
    expect(product.active).toBe(true);
    expect(product.vatApplicable).toBe(true);
    expect(product.cost).toBe(0);
    expect(parseProduct('p2', null).code).toBe('');
  });

  it('ignores prices that are not whole cents', () => {
    expect(parseProduct('p1', { mrp: 12.5 }).mrp).toBe(0);
  });
});

describe('stored fields and changes', () => {
  it('normalises text and the code', () => {
    const fields = toStoredFields(valid({ code: ' tea-1 ', name: ' Tea ', barcode: ' 1234 ' }));
    expect(fields.code).toBe('TEA-1');
    expect(fields.name).toBe('Tea');
    expect(fields.barcode).toBe('1234');
  });

  it('lists only changed fields', () => {
    const before = toStoredFields(valid());
    const after = toStoredFields(valid({ companyPrice: 1100, name: 'Tea 100 g' }));
    const changes = storedChanges(before, after);
    expect(Object.keys(changes.new).sort()).toEqual(['companyPrice', 'name']);
    expect(changes.old.companyPrice).toBe(1000);
  });

  it('reports every field of a create', () => {
    const fields = toStoredFields(valid());
    expect(createdValues(fields).old).toEqual({});
    expect(Object.keys(createdValues(fields).new)).toHaveLength(Object.keys(fields).length);
  });

  it('finds which prices changed', () => {
    expect(
      changedPriceFields(
        { cost: 1, companyPrice: 2, distributorPrice: 3, mrp: 4 },
        { cost: 1, companyPrice: 5, distributorPrice: 3, mrp: 6 },
      ),
    ).toEqual(['companyPrice', 'mrp']);
  });

  it('names the audit action', () => {
    const active = toStoredFields(valid());
    const inactive = toStoredFields(valid({ active: false }));
    expect(auditAction(null, active)).toBe('product.create');
    expect(auditAction(active, inactive)).toBe('product.deactivate');
    expect(auditAction(inactive, active)).toBe('product.reactivate');
    expect(auditAction(active, toStoredFields(valid({ name: 'x' })))).toBe('product.update');
  });
});

describe('findConflicts', () => {
  const others = [
    parseProduct('p1', { code: 'TEA-1', barcode: '12345' }),
    parseProduct('p2', { code: 'COFFEE', barcode: '' }),
  ];

  it('finds a code or barcode used by another product', () => {
    const found = findConflicts({ code: 'tea-1', barcode: '12345' }, others, null);
    expect(found.code?.id).toBe('p1');
    expect(found.barcode?.id).toBe('p1');
  });

  it('ignores the product being edited and empty barcodes', () => {
    const found = findConflicts({ code: 'TEA-1', barcode: '12345' }, others, 'p1');
    expect(found).toEqual({ code: null, barcode: null });
    expect(findConflicts({ code: 'NEW', barcode: '' }, others, null).barcode).toBeNull();
  });
});

describe('filterProducts and sortProducts', () => {
  const products = [
    parseProduct('p1', { code: 'B', name: 'B', categoryId: 'c1', brandId: 'b1', active: true }),
    parseProduct('p2', { code: 'A', name: 'A', categoryId: 'c2', brandId: 'b1', active: false }),
    parseProduct('p3', { code: 'C', name: 'C', categoryId: 'c1', brandId: 'b2', active: true }),
  ];
  const all = { status: 'all', categoryId: '', brandId: '' } as const;

  it('filters by status, category and brand', () => {
    expect(filterProducts(products, all)).toHaveLength(3);
    expect(filterProducts(products, { ...all, status: 'active' }).map((p) => p.id)).toEqual([
      'p1',
      'p3',
    ]);
    expect(filterProducts(products, { ...all, status: 'inactive' }).map((p) => p.id)).toEqual([
      'p2',
    ]);
    expect(filterProducts(products, { ...all, categoryId: 'c1', brandId: 'b2' })).toHaveLength(1);
  });

  it('sorts by code', () => {
    expect(sortProducts(products).map((p) => p.code)).toEqual(['A', 'B', 'C']);
  });
});
