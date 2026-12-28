import { describe, expect, it } from 'vitest';
import { receiveStockSchema, toReceiveMovements } from './stockReceive';

const valid = {
  location: 'store_main',
  note: '  Invoice 88  ',
  lines: [
    { productId: 'tea', qty: 24 },
    { productId: 'soap', qty: 5 },
  ],
};

describe('receiveStockSchema', () => {
  it('accepts a store or a warehouse with lines', () => {
    expect(receiveStockSchema.safeParse(valid).success).toBe(true);
    expect(receiveStockSchema.safeParse({ ...valid, location: 'dist_self' }).success).toBe(true);
  });

  it('refuses vehicles, customers, a blank note, no lines and zero quantities', () => {
    for (const bad of [
      { ...valid, location: 'vehicle1' },
      { ...valid, location: 'cust_1' },
      { ...valid, note: '   ' },
      { ...valid, lines: [] },
      { ...valid, lines: [{ productId: 'tea', qty: 0 }] },
    ]) {
      expect(receiveStockSchema.safeParse(bad).success).toBe(false);
    }
  });
});

describe('toReceiveMovements', () => {
  it('posts one incoming adjustment per line with the trimmed note', () => {
    expect(toReceiveMovements(valid)).toEqual([
      {
        type: 'adjustment',
        productId: 'tea',
        qty: 24,
        fromLocation: null,
        toLocation: 'store_main',
        note: 'Invoice 88',
      },
      {
        type: 'adjustment',
        productId: 'soap',
        qty: 5,
        fromLocation: null,
        toLocation: 'store_main',
        note: 'Invoice 88',
      },
    ]);
  });
});
