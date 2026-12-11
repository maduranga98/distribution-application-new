import { describe, expect, it } from 'vitest';
import { checkMovement } from '../stock/movement';
import { readItems, summariseDiscrepancy, type GrnItem } from './model';
import {
  checkReceipt,
  grnMovementId,
  planReceipt,
  planReturnAll,
  planSend,
  readReceiptLines,
  stockShortages,
  type GrnForPlan,
} from './plan';

function item(productId: string, qtySent: number, extra: Partial<GrnItem> = {}): GrnItem {
  return {
    productId,
    code: productId.toUpperCase(),
    name: `Product ${productId}`,
    packSize: 12,
    baseUnit: 'pcs',
    qtySent,
    qtyReceived: null,
    unitPrice: 2_500,
    shortageAction: null,
    reason: '',
    ...extra,
  };
}

function grn(items: GrnItem[]): GrnForPlan {
  return { id: 'g1', grnNo: 'GRN-000012', distributorId: 'd1', fromStoreId: 's1', items };
}

describe('planSend', () => {
  it('moves each line from the store to the GRN transit location', () => {
    const plan = planSend(grn([item('p1', 24), item('p2', 5)]), 'u1');
    expect(plan.map((m) => m.id)).toEqual(['grn_g1_out_0', 'grn_g1_out_1']);
    expect(plan[0]?.data).toMatchObject({
      type: 'grn_out',
      productId: 'p1',
      qty: 24,
      fromLocation: 'store_s1',
      toLocation: 'transit_g1',
      refType: 'grn',
      refId: 'g1',
      refNo: 'GRN-000012',
      distributorId: 'd1',
      createdBy: 'u1',
    });
  });

  it('only produces movements the stock function accepts', () => {
    const everything = [
      ...planSend(grn([item('p1', 10)]), 'u'),
      ...planReceipt(
        grn([item('p1', 10, { qtyReceived: 6, shortageAction: 'return', reason: 'x' })]),
        'u',
      ),
      ...planReceipt(
        grn([item('p1', 10, { qtyReceived: 6, shortageAction: 'writeOff', reason: 'x' })]),
        'u',
      ),
      ...planReturnAll(grn([item('p1', 10)]), 'reject', 'u', 'no'),
      ...planReturnAll(grn([item('p1', 10)]), 'cancel', 'u', ''),
    ];
    for (const movement of everything) expect(checkMovement(movement.data).ok).toBe(true);
  });
});

describe('planReceipt', () => {
  it('posts grn_in for what arrived and returns a shortage to the store', () => {
    const items = [
      item('p1', 10, { qtyReceived: 7, shortageAction: 'return', reason: 'Torn box' }),
    ];
    const plan = planReceipt(grn(items), 'u2');
    expect(
      plan.map((m) => [m.id, m.data.type, m.data.qty, m.data.fromLocation, m.data.toLocation]),
    ).toEqual([
      ['grn_g1_in_0', 'grn_in', 7, 'transit_g1', 'dist_d1'],
      ['grn_g1_sh_0', 'return', 3, 'transit_g1', 'store_s1'],
    ]);
    expect(plan[1]?.data.note).toBe('Torn box');
  });

  it('records a written-off shortage as a loss with no destination', () => {
    const items = [item('p1', 10, { qtyReceived: 4, shortageAction: 'writeOff', reason: 'Lost' })];
    const plan = planReceipt(grn(items), 'u2');
    expect(plan[1]?.data).toMatchObject({
      type: 'damage',
      qty: 6,
      fromLocation: 'transit_g1',
      toLocation: null,
    });
  });

  it('posts nothing for a line where nothing arrived, other than the shortage', () => {
    const items = [item('p1', 10, { qtyReceived: 0, shortageAction: 'return', reason: 'Refused' })];
    expect(planReceipt(grn(items), 'u').map((m) => m.id)).toEqual(['grn_g1_sh_0']);
  });

  it('posts a single grn_in for a full receipt', () => {
    const items = [item('p1', 10, { qtyReceived: 10 })];
    expect(planReceipt(grn(items), 'u').map((m) => m.data.type)).toEqual(['grn_in']);
  });
});

describe('planReturnAll', () => {
  it('sends every line back to the store with distinct ids for reject and cancel', () => {
    const rejected = planReturnAll(grn([item('p1', 3)]), 'reject', 'u', 'Wrong goods');
    const cancelled = planReturnAll(grn([item('p1', 3)]), 'cancel', 'u', '');
    expect(rejected[0]?.id).toBe('grn_g1_rj_0');
    expect(cancelled[0]?.id).toBe('grn_g1_cx_0');
    expect(rejected[0]?.data).toMatchObject({
      type: 'return',
      qty: 3,
      fromLocation: 'transit_g1',
      toLocation: 'store_s1',
      note: 'Wrong goods',
    });
  });

  it('keeps movement ids unique across phases and lines', () => {
    const ids = new Set([
      grnMovementId('g1', 'out', 0),
      grnMovementId('g1', 'in', 0),
      grnMovementId('g1', 'short', 0),
      grnMovementId('g1', 'reject', 0),
      grnMovementId('g1', 'cancel', 0),
      grnMovementId('g1', 'out', 1),
    ]);
    expect(ids.size).toBe(6);
  });
});

describe('stockShortages', () => {
  it('lists the lines the store cannot cover', () => {
    const items = [item('p1', 10), item('p2', 5), item('p3', 1)];
    const onHand = new Map([
      ['p1', 10],
      ['p2', 4],
    ]);
    expect(stockShortages(items, onHand)).toEqual([
      { productId: 'p2', name: 'Product p2', available: 4, requested: 5 },
      { productId: 'p3', name: 'Product p3', available: 0, requested: 1 },
    ]);
  });
});

describe('checkReceipt', () => {
  const items = [item('p1', 10), item('p2', 4)];

  it('takes a product without a line as fully received', () => {
    const result = checkReceipt(items, []);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.items.map((i) => i.qtyReceived)).toEqual([10, 4]);
      expect(result.discrepancy.hasDiscrepancy).toBe(false);
    }
  });

  it('needs a reason and a choice for every shortage', () => {
    const result = checkReceipt(items, [{ productId: 'p1', qtyReceived: 8 }]);
    expect(result).toEqual({
      ok: false,
      problems: [
        { productId: 'p1', code: 'reason_required' },
        { productId: 'p1', code: 'action_required' },
      ],
    });
  });

  it('refuses more than was sent, bad quantities, repeats and unknown products', () => {
    const result = checkReceipt(items, [
      { productId: 'p1', qtyReceived: 11 },
      { productId: 'p2', qtyReceived: 1.5 },
      { productId: 'p2', qtyReceived: 1 },
      { productId: 'nope', qtyReceived: 1 },
    ]);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.problems.map((p) => p.code).sort()).toEqual([
        'duplicate_line',
        'invalid_quantity',
        'over_received',
        'unknown_product',
      ]);
    }
  });

  it('ignores a stray reason on a line received in full', () => {
    const result = checkReceipt(items, [
      { productId: 'p1', qtyReceived: 10, reason: 'ignored', shortageAction: 'writeOff' },
    ]);
    expect(result.ok && result.items[0]).toMatchObject({ shortageAction: null, reason: '' });
  });

  it('summarises the discrepancy in units and cents', () => {
    const result = checkReceipt(items, [
      { productId: 'p1', qtyReceived: 6, reason: 'Damaged', shortageAction: 'writeOff' },
      { productId: 'p2', qtyReceived: 3, reason: 'Short', shortageAction: 'return' },
    ]);
    expect(result.ok && result.discrepancy).toEqual({
      hasDiscrepancy: true,
      shortLines: 2,
      qtySent: 14,
      qtyReceived: 9,
      qtyShort: 5,
      qtyReturned: 1,
      qtyWrittenOff: 4,
      valueShort: 5 * 2_500,
    });
  });
});

describe('readReceiptLines', () => {
  it('accepts a missing list, a list of objects and rejects anything else', () => {
    expect(readReceiptLines(undefined)).toEqual([]);
    expect(readReceiptLines([{ productId: 'p1', qtyReceived: 1 }])).toHaveLength(1);
    expect(readReceiptLines('x')).toBeNull();
    expect(readReceiptLines([1])).toBeNull();
  });
});

describe('readItems', () => {
  const valid = {
    productId: 'p1',
    code: 'P1',
    name: 'Soap',
    packSize: 12,
    baseUnit: 'pcs',
    qtySent: 12,
    unitPrice: 1_000,
  };

  it('reads valid lines and fills the received fields', () => {
    expect(readItems([valid])?.[0]).toMatchObject({ qtyReceived: null, shortageAction: null });
  });

  it('rejects empty lists, repeats, fractions, negatives and oversized lists', () => {
    expect(readItems([])).toBeNull();
    expect(readItems([valid, valid])).toBeNull();
    expect(readItems([{ ...valid, qtySent: 1.5 }])).toBeNull();
    expect(readItems([{ ...valid, qtySent: 0 }])).toBeNull();
    expect(readItems([{ ...valid, unitPrice: -1 }])).toBeNull();
    expect(readItems([{ ...valid, unitPrice: 10.5 }])).toBeNull();
    const many = Array.from({ length: 51 }, (_, i) => ({ ...valid, productId: `p${i}` }));
    expect(readItems(many)).toBeNull();
    expect(readItems('nope')).toBeNull();
  });
});

describe('summariseDiscrepancy', () => {
  it('reports no discrepancy when everything arrived', () => {
    const summary = summariseDiscrepancy([item('p1', 5, { qtyReceived: 5 })]);
    expect(summary).toMatchObject({ hasDiscrepancy: false, qtyShort: 0, valueShort: 0 });
  });
});
