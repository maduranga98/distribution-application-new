import { describe, expect, it } from 'vitest';
import {
  computeCosting,
  costingSchema,
  emptyCostingValues,
  marginBp,
  parseCosting,
  sellingPriceField,
  type CostingValues,
} from './costing';
import { parseMaterial } from './materials';

const materials = new Map(
  [
    parseMaterial('flour', { name: 'Flour', unit: 'kg', cost: 25_000 }),
    parseMaterial('bag', { name: 'Bag', unit: 'pcs', cost: 500 }),
  ].map((item) => [item.id, item]),
);

const recipe = {
  outputQty: 40,
  lines: [
    { materialId: 'flour', qty: 10_000 },
    { materialId: 'bag', qty: 40 },
  ],
};

const values: CostingValues = {
  extrasQty: 40,
  extras: [
    { kind: 'labour', label: 'Mixing', amount: 30_000 },
    { kind: 'other', label: 'Power', amount: 10_000 },
  ],
  wastageBp: 200,
  markupBp: 2_500,
};

describe('computeCosting', () => {
  it('adds recipe materials, wastage and costs per unit', () => {
    const result = computeCosting(values, recipe, materials);
    expect(result.materials).toBe(270_000);
    expect(result.wastage).toBe(5_400);
    expect(result.extras).toEqual({ packing: 0, labour: 30_000, other: 10_000 });
    expect(result.unit).toBe(7_885);
    expect(result.suggestedPrice).toBe(9_856);
    expect(result.complete).toBe(true);
  });

  it('keeps the other costs on their own unit count', () => {
    const result = computeCosting({ ...values, extrasQty: 80 }, recipe, materials);
    expect(result.unit).toBe(7_385);
  });

  it('costs a product without a recipe from its other costs, rounded half up', () => {
    const result = computeCosting(
      { ...values, extrasQty: 2, extras: [{ kind: 'other', label: 'x', amount: 5 }] },
      null,
      materials,
    );
    expect(result.outputQty).toBe(0);
    expect(result.unit).toBe(3);
  });

  it('is incomplete when a material no longer exists', () => {
    const result = computeCosting(
      values,
      { outputQty: 1, lines: [{ materialId: 'gone', qty: 5 }] },
      materials,
    );
    expect(result.complete).toBe(false);
    expect(result.lines[0]?.missing).toBe(true);
  });

  it('treats half-typed numbers as zero', () => {
    const result = computeCosting(
      { ...values, extrasQty: Number.NaN, wastageBp: Number.NaN, markupBp: Number.NaN },
      null,
      materials,
    );
    expect(result.unit).toBe(40_000);
    expect(result.suggestedPrice).toBe(40_000);
  });

  it('refuses figures outside the safe range', () => {
    const result = computeCosting(
      values,
      { outputQty: 1, lines: [{ materialId: 'flour', qty: 1_000_000_000_000 }] },
      materials,
    );
    expect(result.complete).toBe(false);
    expect(result.suggestedPrice).toBe(0);
  });
});

describe('costing values', () => {
  it('accepts a valid costing and needs a description on each cost', () => {
    expect(costingSchema.safeParse(values).success).toBe(true);
    const unnamed = { ...values, extras: [{ kind: 'other', label: ' ', amount: 1 }] };
    expect(costingSchema.safeParse(unnamed).success).toBe(false);
  });

  it('reads a damaged document safely', () => {
    const parsed = parseCosting('p1', { extras: [{ kind: 'x', amount: 1.5 }] });
    expect(parsed.extrasQty).toBe(1);
    expect(parsed.extras).toEqual([{ kind: 'other', label: '', amount: 0 }]);
    expect(emptyCostingValues(40).extrasQty).toBe(40);
  });

  it('works out margin and the selling price field', () => {
    expect(marginBp(10_000, 7_500)).toBe(2_500);
    expect(marginBp(0, 100)).toBeNull();
    expect(sellingPriceField('principal')).toBe('companyPrice');
    expect(sellingPriceField('direct')).toBe('distributorPrice');
  });
});
