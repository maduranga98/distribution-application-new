import { describe, expect, it } from 'vitest';
import {
  closingMovementId,
  computeDifferences,
  diffStock,
  needsStaffApproval,
  planClosing,
  planResolution,
  summarisePayments,
  valueAtCost,
  type ClosingForPlan,
} from './plan';
import { hasValidClosingId, readStockLines, readTotals, type Totals } from './model';

function totals(stock: [string, number][], cash = 0, cheques = 0, chequeCount = 0): Totals {
  return {
    stock: stock.map(([productId, qty]) => ({ productId, qty })),
    cash,
    cheques,
    chequeCount,
  };
}

function closing(expected: Totals, declared: Totals): ClosingForPlan {
  return {
    id: 'v1_2026-12-10',
    distributorId: 'd1',
    vehicleId: 'v1',
    repId: 'rep1',
    expected,
    declared,
  };
}

describe('diffStock', () => {
  it('is declared minus expected, for products that differ only', () => {
    const diff = diffStock(
      [
        { productId: 'a', qty: 10 },
        { productId: 'b', qty: 5 },
        { productId: 'c', qty: 7 },
      ],
      [
        { productId: 'a', qty: 10 },
        { productId: 'b', qty: 2 },
        { productId: 'c', qty: 9 },
      ],
    );
    expect(diff).toEqual([
      { productId: 'b', qty: -3 },
      { productId: 'c', qty: 2 },
    ]);
  });

  it('treats a product on one side only as zero on the other', () => {
    expect(diffStock([{ productId: 'a', qty: 4 }], [{ productId: 'z', qty: 1 }])).toEqual([
      { productId: 'a', qty: -4 },
      { productId: 'z', qty: 1 },
    ]);
  });

  it('is empty when everything matches, zero lines included', () => {
    expect(diffStock([{ productId: 'a', qty: 0 }], [])).toEqual([]);
  });
});

describe('computeDifferences', () => {
  it('gives signed integer cents for cash and cheques', () => {
    const d = computeDifferences(totals([], 100_000, 50_000, 2), totals([], 95_050, 60_000, 3));
    expect(d).toEqual({ stock: [], cash: -4_950, cheques: 10_000 });
  });
});

describe('planClosing', () => {
  it('unloads everything when the count matches, and opens nothing', () => {
    const plan = planClosing(closing(totals([['a', 10]]), totals([['a', 10]])), 'u1');
    expect(plan.movements).toHaveLength(1);
    expect(plan.movements[0]?.data).toMatchObject({
      type: 'unload',
      qty: 10,
      fromLocation: 'v1',
      toLocation: 'dist_d1',
      refType: 'closing',
      refId: 'v1_2026-12-10',
    });
    expect(plan.shortages).toEqual([]);
    expect(plan.surplus).toEqual([]);
    expect(plan.handover).toBeNull();
  });

  it('unloads only what was counted on a shortage, and leaves the rest on the vehicle', () => {
    const plan = planClosing(closing(totals([['a', 10]]), totals([['a', 7]])), 'u1');
    expect(plan.movements.map((m) => [m.data.type, m.data.qty])).toEqual([['unload', 7]]);
    expect(plan.shortages).toEqual([
      { id: 'sh_v1_2026-12-10_a', kind: 'stock', productId: 'a', qty: 3, amount: 0 },
    ]);
    expect(plan.surplus).toEqual([]);
  });

  it('unloads the expected quantity and adjusts the surplus into the warehouse, flagged', () => {
    const plan = planClosing(closing(totals([['a', 10]]), totals([['a', 12]])), 'u1');
    expect(plan.movements.map((m) => [m.data.type, m.data.qty])).toEqual([
      ['unload', 10],
      ['adjustment', 2],
    ]);
    const adjustment = plan.movements[1]?.data;
    expect(adjustment).toMatchObject({
      fromLocation: null,
      toLocation: 'dist_d1',
      note: 'closing surplus',
      flagged: true,
    });
    expect(plan.surplus).toEqual([{ productId: 'a', qty: 2 }]);
    expect(plan.shortages).toEqual([]);
  });

  it('posts nothing for a zero declared line, and the whole expected quantity is short', () => {
    const plan = planClosing(closing(totals([['a', 6]]), totals([['a', 0]])), 'u1');
    expect(plan.movements).toEqual([]);
    expect(plan.shortages[0]).toMatchObject({ productId: 'a', qty: 6 });
  });

  it('posts nothing for a product that is zero on both sides', () => {
    const plan = planClosing(closing(totals([['a', 0]]), totals([['a', 0]])), 'u1');
    expect(plan.movements).toEqual([]);
    expect(plan.shortages).toEqual([]);
  });

  it('treats a product the rep brought back that was not expected as pure surplus', () => {
    const plan = planClosing(closing(totals([]), totals([['z', 3]])), 'u1');
    expect(plan.movements.map((m) => [m.data.type, m.data.productId, m.data.qty])).toEqual([
      ['adjustment', 'z', 3],
    ]);
  });

  it('mixes surplus, shortage and zero lines in one closing, in product order', () => {
    const plan = planClosing(
      closing(
        totals([
          ['b', 4],
          ['a', 10],
          ['c', 5],
        ]),
        totals([
          ['a', 11],
          ['b', 0],
          ['c', 5],
        ]),
      ),
      'u1',
    );
    expect(plan.movements.map((m) => `${m.data.type}:${m.data.productId}:${m.data.qty}`)).toEqual([
      'unload:a:10',
      'adjustment:a:1',
      'unload:c:5',
    ]);
    expect(plan.shortages.map((s) => `${s.productId}:${s.qty}`)).toEqual(['b:4']);
  });

  it('records a handover and a cash shortage when the rep hands in less cash', () => {
    const plan = planClosing(closing(totals([], 100_000), totals([], 90_000)), 'u1');
    expect(plan.handover).toEqual({
      id: 'v1_2026-12-10',
      expectedCash: 100_000,
      receivedCash: 90_000,
      difference: -10_000,
      expectedCheques: 0,
      receivedCheques: 0,
      chequeDifference: 0,
    });
    expect(plan.shortages).toEqual([
      { id: 'sh_v1_2026-12-10_cash', kind: 'cash', productId: '', qty: 0, amount: 10_000 },
    ]);
  });

  it('records a handover but no shortage when the rep hands in more', () => {
    const plan = planClosing(closing(totals([], 0, 5_000, 1), totals([], 0, 7_500, 1)), 'u1');
    expect(plan.handover?.chequeDifference).toBe(2_500);
    expect(plan.shortages).toEqual([]);
  });

  it('opens a cheque shortage when the cheque value is short', () => {
    const plan = planClosing(closing(totals([], 0, 9_000, 2), totals([], 0, 4_000, 1)), 'u1');
    expect(plan.shortages).toEqual([
      { id: 'sh_v1_2026-12-10_cheque', kind: 'cheque', productId: '', qty: 0, amount: 5_000 },
    ]);
  });

  it('gives movements deterministic ids, so a retry cannot post twice', () => {
    const a = planClosing(closing(totals([['a', 2]]), totals([['a', 3]])), 'u1');
    const b = planClosing(closing(totals([['a', 2]]), totals([['a', 3]])), 'u2');
    expect(a.movements.map((m) => m.id)).toEqual(b.movements.map((m) => m.id));
    expect(a.movements[0]?.id).toBe(closingMovementId('v1_2026-12-10', 'unload', 'a'));
  });
});

describe('summarisePayments', () => {
  const pay = (method: string, status: string, amount: number, type = 'customer') => ({
    type,
    method,
    status,
    amount,
  });

  it('counts cash that stands and cheques that are still received', () => {
    expect(
      summarisePayments([
        pay('cash', 'received', 10_000),
        pay('cash', 'banked', 5_000),
        pay('cash', 'cancelled', 99_000),
        pay('cheque', 'received', 20_000),
        pay('cheque', 'received', 30_000),
        pay('cheque', 'banked', 40_000),
        pay('cheque', 'bounced', 50_000),
        pay('bank_transfer', 'received', 60_000),
        pay('cash', 'received', 70_000, 'distributor'),
      ]),
    ).toEqual({ cash: 15_000, cheques: 50_000, chequeCount: 2 });
  });

  it('ignores amounts that are not whole cents', () => {
    expect(summarisePayments([pay('cash', 'received', 10.5), pay('cash', 'received', 0)])).toEqual({
      cash: 0,
      cheques: 0,
      chequeCount: 0,
    });
  });
});

describe('planResolution', () => {
  const shortage = {
    id: 'sh_c1_a',
    closingId: 'c1',
    distributorId: 'd1',
    vehicleId: 'v1',
    kind: 'stock' as const,
    productId: 'a',
    qty: 3,
  };

  it('writes the missing goods off the vehicle, whichever way it is resolved', () => {
    for (const resolution of ['recovered', 'written_off', 'waived'] as const) {
      const movement = planResolution(shortage, resolution, 'u1', 'reason');
      expect(movement?.data).toMatchObject({
        type: 'writeoff',
        fromLocation: 'v1',
        toLocation: null,
        qty: 3,
        refType: 'repShortage',
      });
      expect(movement?.id).toBe('sh_sh_c1_a_wo');
    }
  });

  it('moves no stock for a money shortage', () => {
    expect(
      planResolution({ ...shortage, kind: 'cash', productId: '', qty: 0 }, 'waived', 'u', 'n'),
    ).toBeNull();
  });
});

describe('needsStaffApproval', () => {
  it('lets owner and manager decide any value', () => {
    expect(needsStaffApproval(10_000_000, 100, 'owner')).toBe(false);
    expect(needsStaffApproval(10_000_000, 100, 'manager')).toBe(false);
  });

  it('stops a distributor above the threshold only', () => {
    expect(needsStaffApproval(101, 100, 'distributor')).toBe(true);
    expect(needsStaffApproval(100, 100, 'distributor')).toBe(false);
  });

  it('treats a threshold of 0 or none as no limit', () => {
    expect(needsStaffApproval(5_000_000, 0, 'distributor')).toBe(false);
    expect(needsStaffApproval(5_000_000, undefined, 'distributor')).toBe(false);
  });
});

describe('valueAtCost', () => {
  it('multiplies whole units by integer cents, and is 0 for a missing cost', () => {
    expect(valueAtCost(3, 8_000)).toBe(24_000);
    expect(valueAtCost(3, undefined)).toBe(0);
    expect(valueAtCost(3, 12.5)).toBe(0);
  });
});

describe('model readers', () => {
  it('reads stock lines strictly', () => {
    expect(readStockLines([{ productId: 'a', qty: 0 }])).toEqual([{ productId: 'a', qty: 0 }]);
    expect(
      readStockLines([
        { productId: 'a', qty: 1 },
        { productId: 'a', qty: 2 },
      ]),
    ).toBeNull();
    expect(readStockLines([{ productId: 'a', qty: -1 }])).toBeNull();
    expect(readStockLines([{ productId: 'a', qty: 1.5 }])).toBeNull();
    expect(readStockLines('x')).toBeNull();
  });

  it('reads totals strictly', () => {
    expect(readTotals({ stock: [], cash: 1, cheques: 2, chequeCount: 1 })).not.toBeNull();
    expect(readTotals({ stock: [], cash: 1.5, cheques: 2, chequeCount: 1 })).toBeNull();
    expect(readTotals({ stock: [], cash: 1, cheques: 2 })).toBeNull();
    expect(readTotals(null)).toBeNull();
  });

  it('checks a closing id is vehicle_date', () => {
    expect(hasValidClosingId('v1_2026-12-10', 'v1', '2026-12-10')).toBe(true);
    expect(hasValidClosingId('v2_2026-12-10', 'v1', '2026-12-10')).toBe(false);
    expect(hasValidClosingId('v1_2026-13-10', 'v1', '2026-13-10')).toBe(false);
  });
});
