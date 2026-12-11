import { describe, expect, it } from 'vitest';
import {
  countAssignments,
  effectivePrices,
  findListNameConflict,
  indexOverrides,
  overrideSchema,
  parseAssignment,
  parsePriceList,
  parsePriceListItem,
  priceListSchema,
  priceListStatus,
} from './priceLists';

const list = (extra: Record<string, unknown> = {}) =>
  parsePriceList('l1', { name: 'Wholesale', effectiveFrom: '2026-12-01', active: true, ...extra });

const item = (extra: Record<string, unknown> = {}) =>
  parsePriceListItem('i1', {
    productId: 'p1',
    companyPrice: 900,
    distributorPrice: null,
    ...extra,
  });

const product = { companyPrice: 1000, distributorPrice: 1100 };

describe('priceListStatus', () => {
  it('is active from its effective date', () => {
    expect(priceListStatus(list(), '2026-12-01')).toBe('active');
    expect(priceListStatus(list(), '2027-01-01')).toBe('active');
  });

  it('is scheduled before its effective date', () => {
    expect(priceListStatus(list(), '2026-11-30')).toBe('scheduled');
  });

  it('is inactive when switched off', () => {
    expect(priceListStatus(list({ active: false }), '2027-01-01')).toBe('inactive');
  });
});

describe('effectivePrices', () => {
  const overrides = indexOverrides([item()]);

  it('uses an override once the list is in effect', () => {
    expect(effectivePrices(product, list(), overrides, 'p1', '2026-12-11')).toEqual({
      companyPrice: 900,
      distributorPrice: 1100,
      overridden: { companyPrice: true, distributorPrice: false },
    });
  });

  it('uses the product prices before the effective date', () => {
    const result = effectivePrices(product, list(), overrides, 'p1', '2026-11-30');
    expect(result.companyPrice).toBe(1000);
    expect(result.overridden).toEqual({ companyPrice: false, distributorPrice: false });
  });

  it('uses the product prices without a list, for an inactive list, or without an override', () => {
    expect(effectivePrices(product, null, overrides, 'p1', '2026-12-11').companyPrice).toBe(1000);
    expect(
      effectivePrices(product, list({ active: false }), overrides, 'p1', '2026-12-11').companyPrice,
    ).toBe(1000);
    expect(effectivePrices(product, list(), overrides, 'other', '2026-12-11').companyPrice).toBe(
      1000,
    );
  });

  it('can override both prices', () => {
    const both = indexOverrides([item({ distributorPrice: 1050 })]);
    const result = effectivePrices(product, list(), both, 'p1', '2026-12-11');
    expect([result.companyPrice, result.distributorPrice]).toEqual([900, 1050]);
  });
});

describe('indexOverrides', () => {
  it('ignores removed overrides', () => {
    expect(indexOverrides([item({ active: false })]).size).toBe(0);
  });

  it('keeps the newest of duplicates', () => {
    const older = parsePriceListItem('a', {
      productId: 'p1',
      companyPrice: 1,
      updatedAt: new Date('2026-01-01'),
    });
    const newer = parsePriceListItem('b', {
      productId: 'p1',
      companyPrice: 2,
      updatedAt: new Date('2026-02-01'),
    });
    expect(indexOverrides([newer, older]).get('p1')?.companyPrice).toBe(2);
    expect(indexOverrides([older, newer]).get('p1')?.companyPrice).toBe(2);
  });
});

describe('overrideSchema', () => {
  const schema = overrideSchema(1200);
  const keys = (values: unknown): string[] => {
    const result = schema.safeParse(values);
    return result.success ? [] : result.error.issues.map((issue) => issue.message);
  };

  it('accepts one or both prices', () => {
    expect(keys({ companyPrice: 900, distributorPrice: null })).toEqual([]);
    expect(keys({ companyPrice: null, distributorPrice: 1000 })).toEqual([]);
    expect(keys({ companyPrice: 900, distributorPrice: 1200 })).toEqual([]);
  });

  it('needs at least one price', () => {
    expect(keys({ companyPrice: null, distributorPrice: null })).toEqual([
      'products.error.overrideEmpty',
    ]);
  });

  it('rejects negative prices and prices above the MRP', () => {
    expect(keys({ companyPrice: -1, distributorPrice: null })).toContain(
      'products.error.negativePrice',
    );
    expect(keys({ companyPrice: 1201, distributorPrice: null })).toContain(
      'products.error.aboveMrp',
    );
  });
});

describe('price list form', () => {
  it('needs a name and a real date', () => {
    expect(
      priceListSchema.safeParse({ name: 'x', effectiveFrom: '2026-12-01', active: true }).success,
    ).toBe(true);
    expect(
      priceListSchema.safeParse({ name: ' ', effectiveFrom: '2026-12-01', active: true }).success,
    ).toBe(false);
    expect(
      priceListSchema.safeParse({ name: 'x', effectiveFrom: '2026-02-30', active: true }).success,
    ).toBe(false);
  });

  it('finds a duplicate name without case', () => {
    expect(findListNameConflict('wholesale', [list()], null)?.id).toBe('l1');
    expect(findListNameConflict('wholesale', [list()], 'l1')).toBeNull();
  });
});

describe('assignments', () => {
  it('counts distributors per list', () => {
    const rows = [
      parseAssignment('d1', { priceListId: 'l1' }),
      parseAssignment('d2', { priceListId: 'l1' }),
      parseAssignment('d3', { priceListId: 'l2' }),
      parseAssignment('d4', {}),
    ];
    const counts = countAssignments(rows);
    expect(counts.get('l1')).toBe(2);
    expect(counts.get('l2')).toBe(1);
    expect(counts.has('')).toBe(false);
  });
});
