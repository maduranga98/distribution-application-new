import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { runDecideClaim } from './decide';

const db = adminDb();

/** A submitted claim of 10 teas (return r1) and 4 biscuits (return r2), all in ret_d1. */
async function world() {
  const companyId = `co-${randomUUID()}`;
  const company = db.doc(`companies/${companyId}`);
  await company.set({ name: 'Test Co', settings: { mode: 'principal', vatRate: 18 } });
  await company.collection('distributors').doc('d1').set({ tradeDiscountPercent: 10 });
  for (const [id, qty] of [
    ['p1', 10],
    ['p2', 4],
  ] as const) {
    await company.collection('products').doc(id).set({ companyPrice: 10_000, vatApplicable: true });
    await company
      .collection('stockBalances')
      .doc(`ret_d1_${id}`)
      .set({ productId: id, location: 'ret_d1', distributorId: 'd1', qty });
  }
  const lines = [
    { returnId: 'r1', productId: 'p1', qty: 10, unitCost: 8_000, claimValue: 80_000 },
    { returnId: 'r2', productId: 'p2', qty: 4, unitCost: 5_000, claimValue: 20_000 },
  ].map((line) => ({ ...line, reason: 'expired', batchNo: '' }));
  await company
    .collection('marketClaims')
    .doc('clm_1')
    .set({
      claimNo: 'CL-000001',
      distributorId: 'd1',
      returnIds: ['r1', 'r2'],
      lines,
      totalValue: 100_000,
      status: 'submitted',
    });
  for (const id of ['r1', 'r2']) {
    await company
      .collection('marketReturns')
      .doc(id)
      .set({ distributorId: 'd1', status: 'claimed' });
  }
  const caller = (role: Caller['role'], distributorId: string | null = null): Caller => ({
    uid: `u-${role}`,
    companyId,
    role,
    distributorId,
  });
  const read = async (path: string) =>
    (
      await company
        .collection(path.split('/')[0] ?? '')
        .doc(path.split('/')[1] ?? '')
        .get()
    ).data();
  return { company, owner: caller('owner'), distributor: caller('distributor', 'd1'), read };
}

// 10 and 4 units at 100.00 less 10% plus 18% VAT.
const FULL = [
  { index: 0, approvedQty: 10, credit: 106_200 },
  { index: 1, approvedQty: 4, credit: 42_480 },
];

describe('decideClaim', () => {
  it('credits the distributor, takes the goods out and settles the returns, once', async () => {
    const w = await world();
    const request = { claimId: 'clm_1', lines: FULL };
    expect(await runDecideClaim(w.owner, request)).toMatchObject({
      status: 'approved',
      approvedValue: 148_680,
      creditNoteNo: 'CN-000001',
      alreadyDone: false,
    });
    expect(await w.read('balanceAdjustments/cn_clm_1')).toMatchObject({
      type: 'credit_note',
      partyType: 'distributor',
      partyId: 'd1',
      amount: -148_680,
    });
    expect((await w.read('stockBalances/ret_d1_p1'))?.qty).toBe(0);
    expect((await w.read('marketReturns/r2'))?.status).toBe('settled');

    expect(await runDecideClaim(w.owner, request)).toMatchObject({ alreadyDone: true });
    expect((await w.company.collection('balanceAdjustments').get()).size).toBe(1);
    expect((await w.company.collection('stockMovements').get()).size).toBe(2);
  });

  it('keeps rejected goods in the returns area', async () => {
    const w = await world();
    const result = await runDecideClaim(w.owner, {
      claimId: 'clm_1',
      lines: [
        { index: 0, approvedQty: 6, credit: 63_720 },
        { index: 1, approvedQty: 0, credit: 0 },
      ],
      note: 'Biscuits were sellable',
    });
    expect(result.status).toBe('partially_approved');
    expect((await w.read('stockBalances/ret_d1_p1'))?.qty).toBe(4);
    expect((await w.read('stockBalances/ret_d1_p2'))?.qty).toBe(4);
    expect((await w.read('marketReturns/r1'))?.status).toBe('settled');
    expect((await w.read('marketReturns/r2'))?.status).toBe('rejected');
  });

  it('gives no credit note when everything is rejected', async () => {
    const w = await world();
    const result = await runDecideClaim(w.owner, {
      claimId: 'clm_1',
      lines: FULL.map(({ index }) => ({ index, approvedQty: 0, credit: 0 })),
      note: 'Not ours',
    });
    expect(result).toMatchObject({ status: 'rejected', creditNoteNo: '' });
    expect((await w.company.collection('balanceAdjustments').get()).size).toBe(0);
  });

  it('refuses a distributor, a missing note and too much credit', async () => {
    const w = await world();
    await expect(
      runDecideClaim(w.distributor, { claimId: 'clm_1', lines: FULL }),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      runDecideClaim(w.owner, {
        claimId: 'clm_1',
        lines: [FULL[0], { index: 1, approvedQty: 0, credit: 0 }],
      }),
    ).rejects.toMatchObject({ details: { code: 'note_required' } });
    await expect(
      runDecideClaim(w.owner, {
        claimId: 'clm_1',
        lines: [{ index: 0, approvedQty: 10, credit: 106_201 }, FULL[1]],
      }),
    ).rejects.toMatchObject({ details: { code: 'bad_claim_credit' } });
    expect((await w.read('marketClaims/clm_1'))?.status).toBe('submitted');
  });
});
