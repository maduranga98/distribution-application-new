import { describe, expect, it } from 'vitest';
import { readLines, type ReturnLine } from './model';
import {
  applyReceipt,
  claimLinesOf,
  claimTotal,
  defaultCredit,
  movementId,
  planInspection,
} from './plan';

const line = (over: Partial<ReturnLine> = {}): ReturnLine => ({
  productId: 'p1',
  name: 'Tea 100g',
  qty: 10,
  reason: 'expired',
  batchNo: 'B1',
  expiryDate: '2026-11-01',
  unitCost: 8000,
  unitPrice: 10000,
  receivedQty: 10,
  outcome: null,
  creditAmount: 0,
  photoPath: '',
  ...over,
});

const base = {
  returnId: 'MR-RVK-000001',
  distributorId: 'd1',
  actor: 'u1',
  approvalValue: 0,
};

describe('readLines', () => {
  it('reads the contract shape and fills the function-owned fields', () => {
    const lines = readLines([
      {
        productId: 'p1',
        name: 'Tea',
        qty: 4,
        reason: 'damaged',
        batchNo: 'B9',
        unitCost: 100,
        unitPrice: 150,
      },
    ]);
    expect(lines).toEqual([
      {
        productId: 'p1',
        name: 'Tea',
        qty: 4,
        reason: 'damaged',
        batchNo: 'B9',
        expiryDate: '',
        unitCost: 100,
        unitPrice: 150,
        receivedQty: null,
        outcome: null,
        creditAmount: 0,
        photoPath: '',
      },
    ]);
  });

  it('refuses a bad quantity, reason, price or an empty list', () => {
    const ok = { productId: 'p', qty: 1, reason: 'other', unitCost: 1, unitPrice: 1 };
    expect(readLines([{ ...ok, qty: 0 }])).toBeNull();
    expect(readLines([{ ...ok, qty: 1.5 }])).toBeNull();
    expect(readLines([{ ...ok, reason: 'lost' }])).toBeNull();
    expect(readLines([{ ...ok, unitPrice: -1 }])).toBeNull();
    expect(readLines([{ ...ok, unitCost: 1.5 }])).toBeNull();
    expect(readLines([])).toBeNull();
    expect(readLines('x')).toBeNull();
  });
});

describe('applyReceipt', () => {
  it('takes an unlisted line as received in full and counts short lines', () => {
    const result = applyReceipt(
      [line({ qty: 10 }), line({ productId: 'p2', qty: 5 })],
      new Map([[1, 3]]),
    );
    expect(result?.lines.map((l) => l.receivedQty)).toEqual([10, 3]);
    expect(result?.shortLines).toBe(1);
  });

  it('accepts a line received as zero and refuses more than collected or negative', () => {
    expect(applyReceipt([line()], new Map([[0, 0]]))?.lines[0]?.receivedQty).toBe(0);
    expect(applyReceipt([line()], new Map([[0, 11]]))).toBeNull();
    expect(applyReceipt([line()], new Map([[0, -1]]))).toBeNull();
  });
});

describe('planInspection: the exact stock movements of each outcome', () => {
  it('resell moves the received quantity out of ret_ and into the warehouse as two adjustments', () => {
    const plan = planInspection({
      ...base,
      lines: [line({ receivedQty: 8 })],
      inputs: [{ index: 0, outcome: 'resell', creditAmount: 0 }],
    });
    if (!plan.ok) throw new Error('expected a plan');
    expect(plan.movements).toEqual([
      {
        id: movementId('MR-RVK-000001', 0, 'out'),
        data: {
          type: 'adjustment',
          productId: 'p1',
          qty: 8,
          fromLocation: 'ret_d1',
          toLocation: null,
          refType: 'marketReturn',
          refId: 'MR-RVK-000001',
          refNo: 'MR-RVK-000001',
          note: 'returns inspection',
          createdBy: 'u1',
          distributorId: 'd1',
        },
      },
      {
        id: movementId('MR-RVK-000001', 0, 'in'),
        data: {
          type: 'adjustment',
          productId: 'p1',
          qty: 8,
          fromLocation: null,
          toLocation: 'dist_d1',
          refType: 'marketReturn',
          refId: 'MR-RVK-000001',
          refNo: 'MR-RVK-000001',
          note: 'returns inspection',
          createdBy: 'u1',
          distributorId: 'd1',
        },
      },
    ]);
    expect(plan.claimLines).toBe(0);
  });

  it('claim and back_to_supplier move nothing and count as claim lines', () => {
    const plan = planInspection({
      ...base,
      lines: [line(), line({ productId: 'p2' })],
      inputs: [
        { index: 0, outcome: 'claim' },
        { index: 1, outcome: 'back_to_supplier' },
      ],
    });
    if (!plan.ok) throw new Error('expected a plan');
    expect(plan.movements).toEqual([]);
    expect(plan.claimLines).toBe(2);
    expect(plan.lines.map((l) => l.outcome)).toEqual(['claim', 'back_to_supplier']);
  });

  it('destroy writes the received quantity off from ret_', () => {
    const plan = planInspection({
      ...base,
      lines: [line({ receivedQty: 6 })],
      inputs: [{ index: 0, outcome: 'destroy', photoPath: 'companies/c/stockPhotos/d1/a.webp' }],
    });
    if (!plan.ok) throw new Error('expected a plan');
    expect(plan.movements).toHaveLength(1);
    expect(plan.movements[0]?.data).toMatchObject({
      type: 'writeoff',
      qty: 6,
      fromLocation: 'ret_d1',
      toLocation: null,
      refType: 'marketReturn',
    });
    expect(plan.lines[0]?.photoPath).toBe('companies/c/stockPhotos/d1/a.webp');
  });

  it('needs a photo to destroy goods above the approval value at cost, and not below it', () => {
    const value = 10 * 8000; // 10 units at cost
    const destroy = (approvalValue: number, photoPath?: string) =>
      planInspection({
        ...base,
        approvalValue,
        lines: [line()],
        inputs: [{ index: 0, outcome: 'destroy', ...(photoPath ? { photoPath } : {}) }],
      });
    expect(destroy(value - 1)).toEqual({
      ok: false,
      failure: { code: 'photo_required', index: 0 },
    });
    expect(destroy(value).ok).toBe(true);
    expect(destroy(0).ok).toBe(true);
    expect(destroy(value - 1, 'p.webp').ok).toBe(true);
  });

  it('uses the received quantity, not the collected one, and skips a line received as zero', () => {
    const plan = planInspection({
      ...base,
      lines: [line({ qty: 10, receivedQty: 4 }), line({ productId: 'p2', receivedQty: 0 })],
      inputs: [{ index: 0, outcome: 'resell' }],
    });
    if (!plan.ok) throw new Error('expected a plan');
    expect(plan.movements.map((m) => m.data.qty)).toEqual([4, 4]);
    expect(plan.lines[1]?.outcome).toBeNull();
    expect(plan.credit).toBe(4 * 10000);
  });

  it('refuses an unreceived return, a missing or repeated line and a line that is not there', () => {
    const run = (lines: ReturnLine[], inputs: Parameters<typeof planInspection>[0]['inputs']) =>
      planInspection({ ...base, lines, inputs });
    expect(run([line({ receivedQty: null })], [{ index: 0, outcome: 'claim' }])).toEqual({
      ok: false,
      failure: { code: 'not_received', index: 0 },
    });
    expect(run([line()], [])).toEqual({ ok: false, failure: { code: 'missing_line', index: 0 } });
    expect(
      run(
        [line()],
        [
          { index: 0, outcome: 'claim' },
          { index: 0, outcome: 'claim' },
        ],
      ),
    ).toEqual({ ok: false, failure: { code: 'duplicate_line', index: 0 } });
    expect(
      run(
        [line()],
        [
          { index: 0, outcome: 'claim' },
          { index: 3, outcome: 'claim' },
        ],
      ),
    ).toEqual({
      ok: false,
      failure: { code: 'missing_line', index: 3 },
    });
  });
});

describe('planInspection: the shop credit', () => {
  it('defaults to the received quantity at the invoice price', () => {
    expect(defaultCredit(line({ receivedQty: 7 }))).toBe(70000);
    expect(defaultCredit(line({ receivedQty: null, qty: 3 }))).toBe(30000);
    const plan = planInspection({
      ...base,
      lines: [line({ receivedQty: 7 })],
      inputs: [{ index: 0, outcome: 'claim' }],
    });
    expect(plan.ok && plan.credit).toBe(70000);
  });

  it('is editable per line, may be zero, and sums across lines', () => {
    const plan = planInspection({
      ...base,
      lines: [line(), line({ productId: 'p2', unitPrice: 500, receivedQty: 2 })],
      inputs: [
        { index: 0, outcome: 'claim', creditAmount: 60000 },
        { index: 1, outcome: 'destroy', creditAmount: 0 },
      ],
    });
    expect(plan.ok && plan.credit).toBe(60000);
    expect(plan.ok && plan.lines.map((l) => l.creditAmount)).toEqual([60000, 0]);
  });

  it('refuses a credit above the received quantity at price, or a fraction of a cent', () => {
    const run = (creditAmount: number) =>
      planInspection({
        ...base,
        lines: [line()],
        inputs: [{ index: 0, outcome: 'claim', creditAmount }],
      });
    expect(run(100001)).toEqual({ ok: false, failure: { code: 'bad_credit', index: 0 } });
    expect(run(100000).ok).toBe(true);
    expect(run(0.5)).toEqual({ ok: false, failure: { code: 'bad_credit', index: 0 } });
  });
});

describe('claims', () => {
  const inspected = (outcome: ReturnLine['outcome'], over: Partial<ReturnLine> = {}) =>
    line({ outcome, ...over });

  it('carry only the lines marked claim or back_to_supplier, at cost on the received quantity', () => {
    const lines = claimLinesOf([
      {
        id: 'r1',
        lines: [
          inspected('claim', { receivedQty: 4 }),
          inspected('resell', { productId: 'p2' }),
          inspected('back_to_supplier', { productId: 'p3', receivedQty: 2, unitCost: 500 }),
          inspected('destroy', { productId: 'p4' }),
          inspected('claim', { productId: 'p5', receivedQty: 0 }),
        ],
      },
      { id: 'r2', lines: [inspected(null)] },
    ]);
    expect(lines.map((l) => [l.returnId, l.productId, l.qty, l.claimValue])).toEqual([
      ['r1', 'p1', 4, 32000],
      ['r1', 'p3', 2, 1000],
    ]);
    expect(claimTotal(lines)).toBe(33000);
  });

  it('keep batch, reason and unit cost for the company', () => {
    const [first] = claimLinesOf([{ id: 'r1', lines: [inspected('claim')] }]);
    expect(first).toMatchObject({ batchNo: 'B1', reason: 'expired', unitCost: 8000 });
  });
});
