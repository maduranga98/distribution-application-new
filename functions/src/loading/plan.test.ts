import { describe, expect, it } from 'vitest';
import { breaksZeroFloor } from '../stock/applyMovement';
import { checkMovement } from '../stock/movement';
import { warehouseQuantities } from './ledger';
import { readLines, totalValue, type LoadingLine } from './model';
import {
  availability,
  loadingMovementId,
  planLoad,
  planUnload,
  shortLines,
  type LoadingForPlan,
} from './plan';

const lines: LoadingLine[] = [
  { productId: 'p1', name: 'Tea 400g', qty: 48, unitPrice: 10_000 },
  { productId: 'p2', name: 'Soap', qty: 10, unitPrice: 2_500 },
];

const loading: LoadingForPlan = {
  id: 'L1',
  loadingNo: 'LD-000007',
  distributorId: 'd1',
  vehicleId: 'v1',
  lines,
};

describe('breaksZeroFloor (the rule the stock trigger applies)', () => {
  it('refuses a decrease below zero unless negative stock is allowed', () => {
    expect(breaksZeroFloor(5, -6, false)).toBe(true);
    expect(breaksZeroFloor(5, -5, false)).toBe(false);
    expect(breaksZeroFloor(5, -6, true)).toBe(false);
  });

  it('never refuses an increase, even from a negative balance', () => {
    expect(breaksZeroFloor(-3, 2, false)).toBe(false);
    expect(breaksZeroFloor(0, 10, false)).toBe(false);
  });
});

describe('availability', () => {
  it('compares every line with the warehouse and reports what is missing', () => {
    const result = availability(lines, new Map([['p1', 50], ['p2', 4]]));
    expect(result).toEqual([
      { productId: 'p1', name: 'Tea 400g', available: 50, requested: 48, short: 0 },
      { productId: 'p2', name: 'Soap', available: 4, requested: 10, short: 6 },
    ]);
  });

  it('treats a product with no balance as empty', () => {
    expect(availability(lines, new Map()).map((line) => line.short)).toEqual([48, 10]);
  });
});

describe('shortLines', () => {
  it('lists only the lines the warehouse cannot serve', () => {
    const short = shortLines(lines, new Map([['p1', 50], ['p2', 4]]), false);
    expect(short.map((line) => line.productId)).toEqual(['p2']);
    expect(short[0]?.short).toBe(6);
  });

  it('serves an exact match', () => {
    expect(shortLines(lines, new Map([['p1', 48], ['p2', 10]]), false)).toEqual([]);
  });

  it('lists every empty line when nothing is in stock', () => {
    expect(shortLines(lines, new Map(), false)).toHaveLength(2);
  });

  it('lists nothing when the company allows negative stock', () => {
    expect(shortLines(lines, new Map(), true)).toEqual([]);
  });
});

describe('warehouseQuantities', () => {
  it('reads the distributor warehouse balances by balance id', () => {
    const balances = new Map([
      ['dist_d1_p1', 50],
      ['dist_d2_p1', 999],
      ['v1_p2', 3],
    ]);
    expect(warehouseQuantities(balances, 'd1', lines)).toEqual(
      new Map([
        ['p1', 50],
        ['p2', 0],
      ]),
    );
  });
});

describe('planLoad and planUnload', () => {
  it('moves each line from the warehouse to the vehicle as a valid load movement', () => {
    const planned = planLoad(loading, 'u1');
    expect(planned.map((p) => p.id)).toEqual(['ld_L1_in_0', 'ld_L1_in_1']);
    expect(planned[0]?.data).toMatchObject({
      type: 'load',
      productId: 'p1',
      qty: 48,
      fromLocation: 'dist_d1',
      toLocation: 'v1',
      refType: 'loading',
      refId: 'L1',
      refNo: 'LD-000007',
      distributorId: 'd1',
      createdBy: 'u1',
    });
    for (const item of planned) expect(checkMovement(item.data).ok).toBe(true);
  });

  it('puts the loaded quantities back with unload movements that carry the reason', () => {
    const planned = planUnload(loading, 'u1', 'Wrong vehicle');
    expect(planned.map((p) => p.id)).toEqual(['ld_L1_cx_0', 'ld_L1_cx_1']);
    expect(planned[1]?.data).toMatchObject({
      type: 'unload',
      qty: 10,
      fromLocation: 'v1',
      toLocation: 'dist_d1',
      note: 'Wrong vehicle',
    });
    for (const item of planned) expect(checkMovement(item.data).ok).toBe(true);
  });

  it('gives each phase and line its own deterministic id', () => {
    expect(loadingMovementId('L1', 'load', 3)).toBe('ld_L1_in_3');
    expect(loadingMovementId('L1', 'cancel', 3)).toBe('ld_L1_cx_3');
  });
});

describe('readLines and totalValue', () => {
  it('accepts well-formed lines and totals them in cents', () => {
    const read = readLines(lines);
    expect(read).toEqual(lines);
    expect(totalValue(lines)).toBe(48 * 10_000 + 10 * 2_500);
  });

  it('refuses empty, duplicate and malformed lines', () => {
    expect(readLines([])).toBeNull();
    expect(readLines('x')).toBeNull();
    expect(readLines([lines[0], lines[0]])).toBeNull();
    expect(readLines([{ ...lines[0], qty: 0 }])).toBeNull();
    expect(readLines([{ ...lines[0], qty: 1.5 }])).toBeNull();
    expect(readLines([{ ...lines[0], unitPrice: -1 }])).toBeNull();
    expect(readLines([{ ...lines[0], productId: '' }])).toBeNull();
    expect(readLines(Array.from({ length: 101 }, (_, i) => ({ ...lines[0], productId: `p${i}` })))).toBeNull();
  });
});
