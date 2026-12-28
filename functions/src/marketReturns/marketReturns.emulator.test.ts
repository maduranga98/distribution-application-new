import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { runInspectMarketReturn, runReceiveMarketReturn, runSubmitClaim } from './handlers';
import { collectMarketReturn } from './collect';

const db = adminDb();

type World = { companyId: string; dist1: Caller; dist2: Caller; owner: Caller; returnId: string };

const caller = (
  companyId: string,
  role: Caller['role'],
  uid: string,
  distributorId: string | null,
): Caller => ({ uid, companyId, role, distributorId });

const LINES = [
  {
    productId: 'p1',
    name: 'Tea',
    qty: 10,
    reason: 'expired',
    batchNo: 'B1',
    unitCost: 8_000,
    unitPrice: 10_000,
  },
  {
    productId: 'p2',
    name: 'Biscuit',
    qty: 4,
    reason: 'damaged',
    batchNo: 'B2',
    unitCost: 5_000,
    unitPrice: 6_000,
  },
];

/** A distributor with 10 teas and 4 biscuits in its returns area and a collected return for them. */
async function world(
  options: {
    status?: string;
    retStock?: Record<string, number>;
    approvalValue?: number;
    id?: string;
  } = {},
): Promise<World> {
  const companyId = `co-${randomUUID()}`;
  const returnId = options.id ?? 'MR-RVK-000001';
  const company = db.doc(`companies/${companyId}`);
  await company.set({
    name: 'Test Co',
    settings: { mode: 'principal', stockAdjustApprovalValue: options.approvalValue ?? 0 },
  });
  for (const id of ['d1', 'd2']) {
    await company.collection('distributors').doc(id).set({ name: id, active: true });
  }
  await company.collection('customers').doc('c1').set({ distributorId: 'd1', balance: 0 });
  for (const [productId, qty] of Object.entries(options.retStock ?? { p1: 10, p2: 4 })) {
    await company.collection('stockBalances').doc(`ret_d1_${productId}`).set({
      productId,
      location: 'ret_d1',
      locationType: 'returns',
      locationId: 'd1',
      distributorId: 'd1',
      qty,
    });
  }
  await company
    .collection('marketReturns')
    .doc(returnId)
    .set({
      returnNo: returnId,
      distributorId: 'd1',
      repId: 'rep1',
      customerId: 'c1',
      date: '2026-12-10',
      vehicleId: 'v1',
      lines: LINES,
      totalAtCost: 100_000,
      totalAtPrice: 124_000,
      status: options.status ?? 'collected',
      note: '',
      photoPaths: [],
    });
  return {
    companyId,
    returnId,
    dist1: caller(companyId, 'distributor', 'u-d1', 'd1'),
    dist2: caller(companyId, 'distributor', 'u-d2', 'd2'),
    owner: caller(companyId, 'owner', 'u-owner', null),
  };
}

const qty = async (w: World, location: string, productId: string): Promise<number> => {
  const snap = await db
    .doc(`companies/${w.companyId}/stockBalances/${location}_${productId}`)
    .get();
  return (snap.get('qty') as number | undefined) ?? 0;
};
const returnDoc = (w: World, id = w.returnId) =>
  db.doc(`companies/${w.companyId}/marketReturns/${id}`).get();
const count = async (w: World, collection: string): Promise<number> =>
  (await db.collection(`companies/${w.companyId}/${collection}`).get()).size;

describe('collectMarketReturn', () => {
  it('moves the goods from the shop into the returns area, once', async () => {
    const w = await world({ retStock: {} });
    expect(await collectMarketReturn(w.companyId, w.returnId, db)).toBe('created');
    expect(await collectMarketReturn(w.companyId, w.returnId, db)).toBe('duplicate');
    const moves = await db.collection(`companies/${w.companyId}/stockMovements`).get();
    expect(moves.docs.map((d) => d.get('toLocation'))).toEqual(LINES.map(() => 'ret_d1'));
    expect(moves.docs.map((d) => d.get('fromLocation'))).toEqual(LINES.map(() => 'cust_c1'));
  });
});

describe('receiveMarketReturn', () => {
  it('marks the return received and records a short line', async () => {
    const w = await world();
    const result = await runReceiveMarketReturn(w.dist1, {
      returnId: w.returnId,
      lines: [{ index: 1, receivedQty: 3 }],
    });
    expect(result).toMatchObject({ status: 'received', alreadyDone: false, lines: 1 });
    const doc = await returnDoc(w);
    expect(doc.get('status')).toBe('received');
    expect(doc.get('lines').map((l: { receivedQty: number }) => l.receivedQty)).toEqual([10, 3]);
    expect(doc.get('shortLines')).toBe(1);
    // The stock stays in the returns area.
    expect(await qty(w, 'ret_d1', 'p1')).toBe(10);
  });

  it('is a no-op the second time', async () => {
    const w = await world();
    await runReceiveMarketReturn(w.dist1, { returnId: w.returnId });
    const again = await runReceiveMarketReturn(w.dist1, {
      returnId: w.returnId,
      lines: [{ index: 0, receivedQty: 1 }],
    });
    expect(again.alreadyDone).toBe(true);
    expect((await returnDoc(w)).get('lines')[0].receivedQty).toBe(10);
  });

  it('refuses more than was collected, another distributor, staff and a return not collected', async () => {
    const w = await world();
    await expect(
      runReceiveMarketReturn(w.dist1, {
        returnId: w.returnId,
        lines: [{ index: 0, receivedQty: 11 }],
      }),
    ).rejects.toMatchObject({ details: { code: 'invalid_received' } });
    await expect(runReceiveMarketReturn(w.dist2, { returnId: w.returnId })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(runReceiveMarketReturn(w.owner, { returnId: w.returnId })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    const inspected = await world({ status: 'inspected', id: 'MR-X-1' });
    await expect(
      runReceiveMarketReturn(inspected.dist1, { returnId: inspected.returnId }),
    ).rejects.toMatchObject({ details: { code: 'wrong_status' } });
    expect((await returnDoc(w)).get('status')).toBe('collected');
  });
});

describe('inspectMarketReturn', () => {
  const received = (over: Parameters<typeof world>[0] = {}) =>
    world({ status: 'received', ...over });

  async function receivedWorld(over: Parameters<typeof world>[0] = {}): Promise<World> {
    const w = await received(over);
    await db
      .doc(`companies/${w.companyId}/marketReturns/${w.returnId}`)
      .update({ lines: LINES.map((l) => ({ ...l, receivedQty: l.qty })) });
    return w;
  }

  it('does not credit the shop again for goods taken off a bill', async () => {
    const w = await receivedWorld();
    await db
      .doc(`companies/${w.companyId}/marketReturns/${w.returnId}`)
      .update({ billNo: 'RT-ABC-000001' });
    const result = await runInspectMarketReturn(w.dist1, {
      returnId: w.returnId,
      lines: [
        { index: 0, outcome: 'resell' },
        { index: 1, outcome: 'claim' },
      ],
    });
    expect(result).toMatchObject({ status: 'inspected', credit: 0, creditNoteNo: '' });
    expect(await count(w, 'balanceAdjustments')).toBe(0);
    expect((await returnDoc(w)).get('creditTotal')).toBe(0);
  });

  it('moves resold stock to the warehouse, keeps claimed stock in ret_, credits the shop once', async () => {
    const w = await receivedWorld();
    const result = await runInspectMarketReturn(w.dist1, {
      returnId: w.returnId,
      lines: [
        { index: 0, outcome: 'resell' },
        { index: 1, outcome: 'claim', creditAmount: 20_000 },
      ],
    });
    expect(result).toMatchObject({
      status: 'inspected',
      alreadyDone: false,
      lines: 1,
      credit: 120_000,
      creditNoteNo: 'CCN-000001',
    });
    expect(await qty(w, 'ret_d1', 'p1')).toBe(0);
    expect(await qty(w, 'dist_d1', 'p1')).toBe(10);
    expect(await qty(w, 'ret_d1', 'p2')).toBe(4);
    expect(await qty(w, 'dist_d1', 'p2')).toBe(0);
    expect(await count(w, 'stockMovements')).toBe(2);

    const credit = await db
      .doc(`companies/${w.companyId}/balanceAdjustments/mr_${w.returnId}`)
      .get();
    expect(credit.data()).toMatchObject({
      type: 'credit_note',
      partyType: 'customer',
      partyId: 'c1',
      distributorId: 'd1',
      amount: -120_000,
    });
    const doc = await returnDoc(w);
    expect(doc.get('status')).toBe('inspected');
    expect(doc.get('creditTotal')).toBe(120_000);
    expect(doc.get('creditAppliedAt')).toBeTruthy();
  });

  it('writes nothing the second time, even with different choices', async () => {
    const w = await receivedWorld();
    const lines = [
      { index: 0, outcome: 'resell' },
      { index: 1, outcome: 'claim' },
    ];
    await runInspectMarketReturn(w.dist1, { returnId: w.returnId, lines });
    const again = await runInspectMarketReturn(w.dist1, {
      returnId: w.returnId,
      lines: [
        { index: 0, outcome: 'claim' },
        { index: 1, outcome: 'resell' },
      ],
    });
    expect(again.alreadyDone).toBe(true);
    expect(await qty(w, 'dist_d1', 'p1')).toBe(10);
    expect(await qty(w, 'dist_d1', 'p2')).toBe(0);
    expect(await count(w, 'stockMovements')).toBe(2);
    expect(await count(w, 'balanceAdjustments')).toBe(1);
    expect(
      (await db.doc(`companies/${w.companyId}/counters/shopCreditNote`).get()).get('value'),
    ).toBe(1);
  });

  it('writes off destroyed stock from ret_, and makes no credit note for a zero credit', async () => {
    const w = await receivedWorld();
    const result = await runInspectMarketReturn(w.dist1, {
      returnId: w.returnId,
      lines: [
        { index: 0, outcome: 'destroy', creditAmount: 0 },
        { index: 1, outcome: 'back_to_supplier', creditAmount: 0 },
      ],
    });
    expect(result).toMatchObject({ credit: 0, creditNoteNo: '' });
    expect(await qty(w, 'ret_d1', 'p1')).toBe(0);
    expect(await qty(w, 'dist_d1', 'p1')).toBe(0);
    expect(await count(w, 'balanceAdjustments')).toBe(0);
    const movements = await db.collection(`companies/${w.companyId}/stockMovements`).get();
    expect(movements.docs.map((d) => d.get('type'))).toEqual(['writeoff']);
  });

  it('needs a photo to destroy goods above the approval value', async () => {
    const w = await receivedWorld({ approvalValue: 50_000 });
    const lines = (photoPath?: string) => [
      { index: 0, outcome: 'destroy' as const, ...(photoPath ? { photoPath } : {}) },
      { index: 1, outcome: 'claim' as const },
    ];
    await expect(
      runInspectMarketReturn(w.dist1, { returnId: w.returnId, lines: lines() }),
    ).rejects.toMatchObject({ details: { code: 'photo_required' } });
    expect((await returnDoc(w)).get('status')).toBe('received');
    expect(await count(w, 'stockMovements')).toBe(0);
    await runInspectMarketReturn(w.dist1, {
      returnId: w.returnId,
      lines: lines(`companies/${w.companyId}/stockPhotos/d1/a.webp`),
    });
    expect((await returnDoc(w)).get('status')).toBe('inspected');
  });

  it('leaves nothing half-written when the returns area is short', async () => {
    const w = await receivedWorld({ retStock: { p1: 3, p2: 4 } });
    await expect(
      runInspectMarketReturn(w.dist1, {
        returnId: w.returnId,
        lines: [
          { index: 0, outcome: 'resell' },
          { index: 1, outcome: 'claim' },
        ],
      }),
    ).rejects.toMatchObject({ details: { code: 'returns_stock_short' } });
    expect(await qty(w, 'ret_d1', 'p1')).toBe(3);
    expect(await qty(w, 'dist_d1', 'p1')).toBe(0);
    expect(await count(w, 'stockMovements')).toBe(0);
    expect(await count(w, 'balanceAdjustments')).toBe(0);
    expect((await returnDoc(w)).get('status')).toBe('received');
  });

  it('refuses a return not yet received, a missing line, an oversized credit and other callers', async () => {
    const collected = await world();
    await expect(
      runInspectMarketReturn(collected.dist1, {
        returnId: collected.returnId,
        lines: [{ index: 0, outcome: 'claim' }],
      }),
    ).rejects.toMatchObject({ details: { code: 'wrong_status' } });

    const w = await receivedWorld();
    await expect(
      runInspectMarketReturn(w.dist1, {
        returnId: w.returnId,
        lines: [{ index: 0, outcome: 'claim' }],
      }),
    ).rejects.toMatchObject({ details: { code: 'missing_line' } });
    await expect(
      runInspectMarketReturn(w.dist1, {
        returnId: w.returnId,
        lines: [
          { index: 0, outcome: 'claim', creditAmount: 100_001 },
          { index: 1, outcome: 'claim' },
        ],
      }),
    ).rejects.toMatchObject({ details: { code: 'bad_credit' } });
    for (const other of [w.dist2, w.owner]) {
      await expect(
        runInspectMarketReturn(other, {
          returnId: w.returnId,
          lines: [
            { index: 0, outcome: 'claim' },
            { index: 1, outcome: 'claim' },
          ],
        }),
      ).rejects.toMatchObject({ code: 'permission-denied' });
    }
  });
});

describe('submitClaim', () => {
  async function inspectedWorld(): Promise<World> {
    const w = await world({ status: 'received' });
    await db
      .doc(`companies/${w.companyId}/marketReturns/${w.returnId}`)
      .update({ lines: LINES.map((l) => ({ ...l, receivedQty: l.qty })) });
    await runInspectMarketReturn(w.dist1, {
      returnId: w.returnId,
      lines: [
        { index: 0, outcome: 'resell' },
        { index: 1, outcome: 'claim' },
      ],
    });
    return w;
  }

  it('builds a claim from the claim lines only, moves no stock and marks the return claimed', async () => {
    const w = await inspectedWorld();
    const movementsBefore = await count(w, 'stockMovements');
    const result = await runSubmitClaim(w.dist1, { returnIds: [w.returnId] });
    expect(result).toMatchObject({
      claimNo: 'CL-000001',
      status: 'submitted',
      alreadyDone: false,
      totalValue: 4 * 5_000,
      lineCount: 1,
    });
    const claim = await db.doc(`companies/${w.companyId}/marketClaims/${result.claimId}`).get();
    expect(claim.get('lines')).toEqual([
      {
        returnId: w.returnId,
        productId: 'p2',
        qty: 4,
        reason: 'damaged',
        batchNo: 'B2',
        unitCost: 5_000,
        claimValue: 20_000,
      },
    ]);
    expect(claim.get('returnIds')).toEqual([w.returnId]);
    expect(claim.get('distributorId')).toBe('d1');
    expect((await returnDoc(w)).get('status')).toBe('claimed');
    expect(await count(w, 'stockMovements')).toBe(movementsBefore);
  });

  it('is a no-op when repeated: the same claim, one number', async () => {
    const w = await inspectedWorld();
    const first = await runSubmitClaim(w.dist1, { returnIds: [w.returnId] });
    const second = await runSubmitClaim(w.dist1, { returnIds: [w.returnId] });
    expect(second).toMatchObject({
      claimId: first.claimId,
      claimNo: 'CL-000001',
      alreadyDone: true,
    });
    expect(await count(w, 'marketClaims')).toBe(1);
    expect((await db.doc(`companies/${w.companyId}/counters/claim`).get()).get('value')).toBe(1);
  });

  it('refuses a return that is not inspected, has no claim lines, or belongs to someone else', async () => {
    const fresh = await world({ status: 'received' });
    await expect(
      runSubmitClaim(fresh.dist1, { returnIds: [fresh.returnId] }),
    ).rejects.toMatchObject({
      details: { code: 'not_claimable' },
    });

    const w = await world({ status: 'received' });
    await db
      .doc(`companies/${w.companyId}/marketReturns/${w.returnId}`)
      .update({ lines: LINES.map((l) => ({ ...l, receivedQty: l.qty })) });
    await runInspectMarketReturn(w.dist1, {
      returnId: w.returnId,
      lines: [
        { index: 0, outcome: 'resell' },
        { index: 1, outcome: 'resell' },
      ],
    });
    await expect(runSubmitClaim(w.dist1, { returnIds: [w.returnId] })).rejects.toMatchObject({
      details: { code: 'no_claim_lines' },
    });
    await expect(runSubmitClaim(w.dist2, { returnIds: [w.returnId] })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(runSubmitClaim(w.owner, { returnIds: [w.returnId] })).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(await count(w, 'marketClaims')).toBe(0);
    expect((await returnDoc(w)).get('status')).toBe('inspected');
  });
});
