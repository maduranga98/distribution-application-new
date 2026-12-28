import { randomUUID } from 'node:crypto';
import { FieldValue, Timestamp } from 'firebase-admin/firestore';
import { describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { computeExpected } from './expected';
import {
  runAdjustClosing,
  runApproveClosing,
  runRejectClosing,
  runResolveShortage,
} from './handlers';

const db = adminDb();
const DATE = '2026-12-10';
const CLOSING = `v1_${DATE}`;
const at = (time: string) => Timestamp.fromDate(new Date(`${DATE}T${time}+05:30`));

type World = {
  companyId: string;
  owner: Caller;
  manager: Caller;
  store: Caller;
  rep: Caller;
  dist1: Caller;
  dist2: Caller;
};

type Options = {
  vehicleStock?: Record<string, number>;
  declared?: { stock: [string, number][]; cash: number; cheques: number; chequeCount: number };
  approvalValue?: number;
  allowNegativeStock?: boolean;
  /** Skip the payments seed. */
  noPayments?: boolean;
};

function caller(
  companyId: string,
  role: Caller['role'],
  uid: string,
  distributorId: string | null,
): Caller {
  return { uid, companyId, role, distributorId };
}

/**
 * A company with a vehicle of distributor d1 holding stock, a rep's payments for the day
 * (and some that must not count), and a submitted closing.
 */
async function world(options: Options = {}): Promise<World> {
  const companyId = `co-${randomUUID()}`;
  const company = db.doc(`companies/${companyId}`);
  await company.set({
    name: 'Test Co',
    settings: {
      mode: 'principal',
      allowNegativeStock: options.allowNegativeStock ?? false,
      stockAdjustApprovalValue: options.approvalValue ?? 0,
    },
  });
  for (const id of ['d1', 'd2']) {
    await company.collection('distributors').doc(id).set({ name: id, active: true });
  }
  await company.collection('vehicles').doc('v1').set({ distributorId: 'd1', active: true });
  await company.collection('products').doc('p1').set({ name: 'Tea', cost: 8_000, active: true });
  await company
    .collection('products')
    .doc('p2')
    .set({ name: 'Biscuit', cost: 5_000, active: true });
  const stock = options.vehicleStock ?? { p1: 10, p2: 4 };
  for (const [productId, qty] of Object.entries(stock)) {
    await company.collection('stockBalances').doc(`v1_${productId}`).set({
      productId,
      location: 'v1',
      locationType: 'vehicle',
      locationId: 'v1',
      distributorId: 'd1',
      qty,
    });
  }

  if (!options.noPayments) {
    const payment = (extra: Record<string, unknown>) => ({
      type: 'customer',
      partyId: 'c1',
      distributorId: 'd1',
      receivedBy: 'rep1',
      repId: 'rep1',
      method: 'cash',
      status: 'received',
      amount: 10_000,
      createdAt: at('10:00:00'),
      ...extra,
    });
    const payments = company.collection('payments');
    await payments.doc('cash1').set(payment({ amount: 60_000 }));
    await payments.doc('cash2').set(payment({ amount: 40_000, createdAt: at('15:30:00') }));
    await payments.doc('cash-cancelled').set(payment({ amount: 99_000, status: 'cancelled' }));
    await payments.doc('chq1').set(payment({ method: 'cheque', amount: 25_000, chequeNo: '1' }));
    await payments
      .doc('chq-banked')
      .set(payment({ method: 'cheque', amount: 77_000, status: 'banked' }));
    await payments.doc('other-rep').set(payment({ receivedBy: 'rep2', amount: 55_000 }));
    await payments
      .doc('other-day')
      .set(payment({ createdAt: Timestamp.fromDate(new Date('2026-12-11T10:00:00+05:30')) }));
    await payments.doc('other-dist').set(payment({ distributorId: 'd2', amount: 33_000 }));
  }

  const declared = options.declared ?? {
    stock: [
      ['p1', 10],
      ['p2', 4],
    ],
    cash: 100_000,
    cheques: 25_000,
    chequeCount: 1,
  };
  await company
    .collection('dayClosings')
    .doc(CLOSING)
    .set({
      distributorId: 'd1',
      vehicleId: 'v1',
      repId: 'rep1',
      date: DATE,
      status: 'submitted',
      version: 1,
      declared: {
        stock: declared.stock.map(([productId, qty]) => ({ productId, qty })),
        cash: declared.cash,
        cheques: declared.cheques,
        chequeCount: declared.chequeCount,
      },
      submittedBy: 'rep1',
      submittedAt: FieldValue.serverTimestamp(),
    });

  return {
    companyId,
    owner: caller(companyId, 'owner', 'owner-1', null),
    manager: caller(companyId, 'manager', 'manager-1', null),
    store: caller(companyId, 'store', 'store-1', null),
    rep: caller(companyId, 'rep', 'rep1', 'd1'),
    dist1: caller(companyId, 'distributor', 'dist-user-1', 'd1'),
    dist2: caller(companyId, 'distributor', 'dist-user-2', 'd2'),
  };
}

async function qty(w: World, location: string, productId: string): Promise<number> {
  const snap = await db
    .doc(`companies/${w.companyId}/stockBalances/${location}_${productId}`)
    .get();
  const value: unknown = snap.get('qty');
  return typeof value === 'number' ? value : 0;
}

function closingDoc(w: World) {
  return db.doc(`companies/${w.companyId}/dayClosings/${CLOSING}`);
}

async function count(w: World, collection: string): Promise<number> {
  return (await db.collection(`companies/${w.companyId}/${collection}`).get()).size;
}

/** A world whose expected figures have been computed, as the trigger does. */
async function computed(options: Options = {}): Promise<World> {
  const w = await world(options);
  expect((await computeExpected(w.companyId, CLOSING, db)).status).toBe('computed');
  return w;
}

describe('the day summary', () => {
  it('lists what was sold and takes cash returns out of the expected cash', async () => {
    const w = await world();
    const invoices = db.collection(`companies/${w.companyId}/invoices`);
    const invoice = { distributorId: 'd1', repId: 'rep1', date: DATE };
    await invoices.doc('s1').set({
      ...invoice,
      type: 'sale',
      total: 150_000,
      lines: [{ productId: 'p1', qty: 3, lineTotal: 150_000 }],
    });
    await invoices.doc('r1').set({ ...invoice, type: 'return', total: 10_000, cashRefund: true, lines: [] });
    await computeExpected(w.companyId, CLOSING, db);

    const data = (await closingDoc(w).get()).data();
    expect(data?.expected).toMatchObject({ cash: 90_000 });
    expect(data?.summary).toMatchObject({
      sold: [{ productId: 'p1', qty: 3, amount: 150_000 }],
      sales: 150_000,
      cashReturns: 10_000,
      cash: 90_000,
    });
  });
});

describe('a day end with nothing counted', () => {
  async function marked(submittedAt: Timestamp = Timestamp.now()): Promise<World> {
    const w = await world();
    await closingDoc(w).update({ declared: FieldValue.delete(), submittedAt });
    await db.doc(`companies/${w.companyId}/invoices/s1`).set({
      distributorId: 'd1',
      vehicleId: 'v1',
      repId: 'rep1',
      date: DATE,
      type: 'sale',
      total: 100_000,
      lines: [{ productId: 'p1', qty: 2, lineTotal: 100_000 }],
    });
    return w;
  }

  it('waits for the bills to reach the vehicle stock', async () => {
    const w = await marked();
    await expect(computeExpected(w.companyId, CLOSING, db)).rejects.toThrow('still being applied');
    expect((await closingDoc(w).get()).get('expected')).toBeUndefined();
  });

  it('takes what the books say as handed in, with no differences', async () => {
    const w = await marked();
    const processed = db.collection(`companies/${w.companyId}/stockProcessed`);
    await processed.doc('invoice_s1').set({ status: 'applied' });
    await processed.doc('inv_s1_0').set({ status: 'applied' });
    expect(await computeExpected(w.companyId, CLOSING, db)).toEqual({ status: 'computed' });

    const data = (await closingDoc(w).get()).data();
    expect(data?.counted).toBe(false);
    expect(data?.declared).toEqual(data?.expected);
    expect(data?.differences).toEqual({ stock: [], cash: 0, cheques: 0 });
  });

  it('stops waiting after ten minutes', async () => {
    const w = await marked(Timestamp.fromMillis(Date.now() - 11 * 60 * 1000));
    expect((await computeExpected(w.companyId, CLOSING, db)).status).toBe('computed');
  });
});

describe('onDayClosingCreated (computeExpected)', () => {
  it('works out expected stock, cash and cheques for that rep and day, and the differences', async () => {
    const w = await world({
      declared: {
        stock: [
          ['p1', 8],
          ['p2', 5],
        ],
        cash: 90_000,
        cheques: 30_000,
        chequeCount: 2,
      },
    });
    expect(await computeExpected(w.companyId, CLOSING, db)).toEqual({ status: 'computed' });

    const data = (await closingDoc(w).get()).data();
    expect(data?.expected).toEqual({
      stock: [
        { productId: 'p1', qty: 10 },
        { productId: 'p2', qty: 4 },
      ],
      cash: 100_000, // two cash payments; the cancelled one, the other rep, day and distributor do not count
      cheques: 25_000, // only the cheque still 'received'
      chequeCount: 1,
    });
    expect(data?.differences).toEqual({
      stock: [
        { productId: 'p1', qty: -2 },
        { productId: 'p2', qty: 1 },
      ],
      cash: -10_000,
      cheques: 5_000,
    });
    expect(data?.expectedVersion).toBe(1);
  });

  it('is idempotent: a second run writes nothing', async () => {
    const w = await computed();
    const before = (await closingDoc(w).get()).get('expectedAt') as Timestamp;
    expect(await computeExpected(w.companyId, CLOSING, db)).toEqual({ status: 'already_done' });
    expect(((await closingDoc(w).get()).get('expectedAt') as Timestamp).isEqual(before)).toBe(true);
  });

  it('counts again when the rep resubmits a rejected closing (a higher version)', async () => {
    const w = await computed();
    await runRejectClosing(w.dist1, { closingId: CLOSING, note: 'Count again' }, db);
    await db.doc(`companies/${w.companyId}/stockBalances/v1_p1`).update({ qty: 6 });
    await closingDoc(w).update({ status: 'submitted', version: 2 });
    expect(await computeExpected(w.companyId, CLOSING, db)).toEqual({ status: 'computed' });
    const data = (await closingDoc(w).get()).data();
    expect(data?.expectedVersion).toBe(2);
    expect((data?.expected as { stock: { qty: number }[] }).stock[0]?.qty).toBe(6);
  });

  it('sends a closing with unusable counts back to the rep', async () => {
    const w = await world();
    await closingDoc(w).update({ 'declared.stock': [{ productId: 'p1', qty: -3 }] });
    expect((await computeExpected(w.companyId, CLOSING, db)).status).toBe('invalid');
    const data = (await closingDoc(w).get()).data();
    expect(data?.status).toBe('rejected');
    expect(data?.reviewedBy).toBe('system');
  });
});

describe('approveClosing', () => {
  it('unloads a matching count into the warehouse and opens nothing', async () => {
    const w = await computed();
    const out = await runApproveClosing(w.dist1, { closingId: CLOSING }, db);
    expect(out).toMatchObject({
      status: 'approved',
      alreadyDone: false,
      shortages: 0,
      surplusLines: 0,
    });
    expect(await qty(w, 'v1', 'p1')).toBe(0);
    expect(await qty(w, 'v1', 'p2')).toBe(0);
    expect(await qty(w, 'dist_d1', 'p1')).toBe(10);
    expect(await qty(w, 'dist_d1', 'p2')).toBe(4);
    expect(await count(w, 'repShortages')).toBe(0);
    expect(await count(w, 'cashHandovers')).toBe(0);

    const movement = await db
      .doc(`companies/${w.companyId}/stockMovements/clo_${CLOSING}_ul_p1`)
      .get();
    expect(movement.data()).toMatchObject({
      type: 'unload',
      qty: 10,
      fromLocation: 'v1',
      toLocation: 'dist_d1',
      refType: 'closing',
      refId: CLOSING,
    });
    const closing = (await closingDoc(w).get()).data();
    expect(closing).toMatchObject({ status: 'approved', reviewedBy: 'dist-user-1' });
  });

  it('keeps missing goods on the vehicle and opens a shortage valued at cost', async () => {
    const w = await computed({
      declared: {
        stock: [
          ['p1', 7],
          ['p2', 0],
        ],
        cash: 100_000,
        cheques: 25_000,
        chequeCount: 1,
      },
    });
    const out = await runApproveClosing(w.dist1, { closingId: CLOSING }, db);
    expect(out.shortages).toBe(2);
    // unloaded 7 of p1; p2 declared 0, so nothing is unloaded
    expect(await qty(w, 'dist_d1', 'p1')).toBe(7);
    expect(await qty(w, 'dist_d1', 'p2')).toBe(0);
    // the missing goods stay on the vehicle's balance
    expect(await qty(w, 'v1', 'p1')).toBe(3);
    expect(await qty(w, 'v1', 'p2')).toBe(4);
    expect(await count(w, 'stockMovements')).toBe(1);

    const p1 = await db.doc(`companies/${w.companyId}/repShortages/sh_${CLOSING}_p1`).get();
    expect(p1.data()).toMatchObject({
      closingId: CLOSING,
      repId: 'rep1',
      distributorId: 'd1',
      vehicleId: 'v1',
      kind: 'stock',
      productId: 'p1',
      qty: 3,
      valueAtCost: 24_000,
      status: 'open',
    });
    const p2 = await db.doc(`companies/${w.companyId}/repShortages/sh_${CLOSING}_p2`).get();
    expect(p2.data()).toMatchObject({ qty: 4, valueAtCost: 20_000, status: 'open' });
  });

  it('posts a surplus as a flagged adjustment into the warehouse', async () => {
    const w = await computed({
      declared: {
        stock: [
          ['p1', 12],
          ['p2', 4],
        ],
        cash: 100_000,
        cheques: 25_000,
        chequeCount: 1,
      },
    });
    const out = await runApproveClosing(w.dist1, { closingId: CLOSING }, db);
    expect(out).toMatchObject({ shortages: 0, surplusLines: 1 });
    expect(await qty(w, 'v1', 'p1')).toBe(0);
    expect(await qty(w, 'dist_d1', 'p1')).toBe(12);
    const adjustment = await db
      .doc(`companies/${w.companyId}/stockMovements/clo_${CLOSING}_sp_p1`)
      .get();
    expect(adjustment.data()).toMatchObject({
      type: 'adjustment',
      qty: 2,
      fromLocation: null,
      toLocation: 'dist_d1',
      note: 'closing surplus',
      flagged: true,
    });
    expect((await closingDoc(w).get()).get('hasSurplus')).toBe(true);
  });

  it('records a handover and an open cash shortage when the rep hands in less', async () => {
    const w = await computed({
      declared: {
        stock: [
          ['p1', 10],
          ['p2', 4],
        ],
        cash: 90_000,
        cheques: 25_000,
        chequeCount: 1,
      },
    });
    await runApproveClosing(w.dist1, { closingId: CLOSING }, db);
    const handover = await db.doc(`companies/${w.companyId}/cashHandovers/${CLOSING}`).get();
    expect(handover.data()).toMatchObject({
      closingId: CLOSING,
      repId: 'rep1',
      expectedCash: 100_000,
      receivedCash: 90_000,
      difference: -10_000,
      receivedBy: 'dist-user-1',
    });
    const shortage = await db.doc(`companies/${w.companyId}/repShortages/sh_${CLOSING}_cash`).get();
    expect(shortage.data()).toMatchObject({ kind: 'cash', valueAtCost: 10_000, status: 'open' });
    // The cash the distributor counted in (not what was expected) enters its cash book once.
    const entry = await db.doc(`companies/${w.companyId}/cashbook/handover_in_${CLOSING}`).get();
    expect(entry.data()).toMatchObject({
      kind: 'handover_in',
      amount: 90_000,
      distributorId: 'd1',
      refType: 'closing',
    });
  });

  it('writes nothing the second time it is approved', async () => {
    const w = await computed({
      declared: {
        stock: [
          ['p1', 7],
          ['p2', 5],
        ],
        cash: 90_000,
        cheques: 25_000,
        chequeCount: 1,
      },
    });
    await runApproveClosing(w.dist1, { closingId: CLOSING }, db);
    const movements = await count(w, 'stockMovements');
    const shortages = await count(w, 'repShortages');
    const balances = [
      await qty(w, 'v1', 'p1'),
      await qty(w, 'dist_d1', 'p1'),
      await qty(w, 'dist_d1', 'p2'),
    ];
    const reviewedAt = (await closingDoc(w).get()).get('reviewedAt') as Timestamp;

    const again = await runApproveClosing(w.dist1, { closingId: CLOSING }, db);
    expect(again).toMatchObject({ status: 'approved', alreadyDone: true });
    expect(await count(w, 'stockMovements')).toBe(movements);
    expect(await count(w, 'repShortages')).toBe(shortages);
    expect([
      await qty(w, 'v1', 'p1'),
      await qty(w, 'dist_d1', 'p1'),
      await qty(w, 'dist_d1', 'p2'),
    ]).toEqual(balances);
    expect(((await closingDoc(w).get()).get('reviewedAt') as Timestamp).isEqual(reviewedAt)).toBe(
      true,
    );
  });

  it('refuses while the expected figures are missing', async () => {
    const w = await world();
    await expect(runApproveClosing(w.dist1, { closingId: CLOSING }, db)).rejects.toMatchObject({
      code: 'failed-precondition',
      details: { code: 'expected_pending' },
    });
    expect(await count(w, 'stockMovements')).toBe(0);
  });

  it('refuses a vehicle that no longer holds the expected stock, and writes nothing', async () => {
    const w = await computed();
    await db.doc(`companies/${w.companyId}/stockBalances/v1_p1`).update({ qty: 2 });
    await expect(runApproveClosing(w.dist1, { closingId: CLOSING }, db)).rejects.toMatchObject({
      details: { code: 'vehicle_stock_changed' },
    });
    expect(await count(w, 'stockMovements')).toBe(0);
    expect((await closingDoc(w).get()).get('status')).toBe('submitted');
  });

  it('lets only the closing’s distributor, an owner or a manager approve', async () => {
    const w = await computed();
    await expect(runApproveClosing(w.dist2, { closingId: CLOSING }, db)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(runApproveClosing(w.rep, { closingId: CLOSING }, db)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(runApproveClosing(w.store, { closingId: CLOSING }, db)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    expect(await count(w, 'stockMovements')).toBe(0);
    await expect(runApproveClosing(w.manager, { closingId: CLOSING }, db)).resolves.toMatchObject({
      status: 'approved',
    });
  });

  it('lets an owner approve', async () => {
    const w = await computed();
    await expect(runApproveClosing(w.owner, { closingId: CLOSING }, db)).resolves.toMatchObject({
      status: 'approved',
    });
  });
});

describe('rejectClosing', () => {
  it('needs a note, moves nothing, and is safe to repeat', async () => {
    const w = await computed();
    await expect(
      runRejectClosing(w.dist1, { closingId: CLOSING, note: '  ' }, db),
    ).rejects.toMatchObject({
      code: 'invalid-argument',
    });
    const out = await runRejectClosing(w.dist1, { closingId: CLOSING, note: 'Recount p2' }, db);
    expect(out).toMatchObject({ status: 'rejected', alreadyDone: false });
    expect((await closingDoc(w).get()).data()).toMatchObject({
      status: 'rejected',
      reviewNote: 'Recount p2',
      reviewedBy: 'dist-user-1',
    });
    expect(await count(w, 'stockMovements')).toBe(0);
    await expect(
      runRejectClosing(w.dist1, { closingId: CLOSING, note: 'Recount p2' }, db),
    ).resolves.toMatchObject({ alreadyDone: true });
  });

  it('cannot be approved afterwards, and another distributor cannot reject it', async () => {
    const w = await computed();
    await expect(
      runRejectClosing(w.dist2, { closingId: CLOSING, note: 'x' }, db),
    ).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await runRejectClosing(w.dist1, { closingId: CLOSING, note: 'No' }, db);
    await expect(runApproveClosing(w.dist1, { closingId: CLOSING }, db)).rejects.toMatchObject({
      details: { code: 'wrong_status' },
    });
  });

  it('cannot reject an approved closing', async () => {
    const w = await computed();
    await runApproveClosing(w.dist1, { closingId: CLOSING }, db);
    await expect(
      runRejectClosing(w.dist1, { closingId: CLOSING, note: 'late' }, db),
    ).rejects.toMatchObject({
      details: { code: 'wrong_status' },
    });
  });
});

describe('adjustClosing', () => {
  const adjustment = {
    closingId: CLOSING,
    stock: [
      { productId: 'p1', qty: 10 },
      { productId: 'p2', qty: 3 },
    ],
    cash: 100_000,
    cheques: 25_000,
    chequeCount: 1,
    note: 'One biscuit pack was on the shelf',
  };

  it('keeps both values in the history and recomputes the differences', async () => {
    const w = await computed({
      declared: {
        stock: [
          ['p1', 8],
          ['p2', 4],
        ],
        cash: 90_000,
        cheques: 25_000,
        chequeCount: 1,
      },
    });
    const out = await runAdjustClosing(w.dist1, adjustment, db);
    expect(out).toMatchObject({ status: 'adjusted', alreadyDone: false });

    const data = (await closingDoc(w).get()).data();
    expect(data?.status).toBe('adjusted');
    expect(data?.declared).toMatchObject({ cash: 100_000 });
    expect(data?.differences).toEqual({
      stock: [{ productId: 'p2', qty: -1 }],
      cash: 0,
      cheques: 0,
    });
    const history = data?.history as {
      note: string;
      by: string;
      before: { cash: number; stock: { productId: string; qty: number }[] };
      after: { cash: number };
    }[];
    expect(history).toHaveLength(1);
    expect(history[0]).toMatchObject({ note: adjustment.note, by: 'dist-user-1' });
    expect(history[0]?.before.cash).toBe(90_000);
    expect(history[0]?.before.stock[0]).toEqual({ productId: 'p1', qty: 8 });
    expect(history[0]?.after.cash).toBe(100_000);
  });

  it('appends to the history on a second correction and approves on the corrected counts', async () => {
    const w = await computed();
    await runAdjustClosing(w.dist1, adjustment, db);
    await runAdjustClosing(
      w.dist1,
      { ...adjustment, stock: [{ productId: 'p1', qty: 9 }], note: 'again' },
      db,
    );
    expect((await closingDoc(w).get()).get('history')).toHaveLength(2);

    await runApproveClosing(w.dist1, { closingId: CLOSING }, db);
    expect(await qty(w, 'dist_d1', 'p1')).toBe(9);
    expect(await qty(w, 'v1', 'p1')).toBe(1);
  });

  it('is for the closing’s distributor only, and refuses a product that does not exist', async () => {
    const w = await computed();
    await expect(runAdjustClosing(w.dist2, adjustment, db)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(runAdjustClosing(w.owner, adjustment, db)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(
      runAdjustClosing(w.dist1, { ...adjustment, stock: [{ productId: 'ghost', qty: 1 }] }, db),
    ).rejects.toMatchObject({ details: { code: 'unknown_product' } });
    await expect(
      runAdjustClosing(
        w.dist1,
        {
          ...adjustment,
          stock: [
            { productId: 'p1', qty: 1 },
            { productId: 'p1', qty: 2 },
          ],
        },
        db,
      ),
    ).rejects.toMatchObject({ details: { code: 'invalid_declared' } });
  });

  it('cannot change an approved closing', async () => {
    const w = await computed();
    await runApproveClosing(w.dist1, { closingId: CLOSING }, db);
    await expect(runAdjustClosing(w.dist1, adjustment, db)).rejects.toMatchObject({
      details: { code: 'wrong_status' },
    });
  });
});

describe('resolveShortage', () => {
  const shortageId = `sh_${CLOSING}_p1`;

  async function withShortage(options: Options = {}): Promise<World> {
    const w = await computed({
      declared: {
        stock: [
          ['p1', 7],
          ['p2', 4],
        ],
        cash: 100_000,
        cheques: 25_000,
        chequeCount: 1,
      },
      ...options,
    });
    await runApproveClosing(w.dist1, { closingId: CLOSING }, db);
    return w;
  }

  it('writes the goods off the vehicle with a note', async () => {
    const w = await withShortage();
    expect(await qty(w, 'v1', 'p1')).toBe(3);
    const out = await runResolveShortage(
      w.dist1,
      { shortageId, resolution: 'written_off', note: 'Spoiled' },
      db,
    );
    expect(out).toMatchObject({
      status: 'written_off',
      alreadyDone: false,
      movementId: `sh_${shortageId}_wo`,
    });
    expect(await qty(w, 'v1', 'p1')).toBe(0);
    const movement = await db
      .doc(`companies/${w.companyId}/stockMovements/${out.movementId}`)
      .get();
    expect(movement.data()).toMatchObject({
      type: 'writeoff',
      fromLocation: 'v1',
      toLocation: null,
      qty: 3,
    });
    expect(
      (await db.doc(`companies/${w.companyId}/repShortages/${shortageId}`).get()).data(),
    ).toMatchObject({
      status: 'written_off',
      note: 'Spoiled',
    });
  });

  it('requires a note to write off or waive, but not to recover', async () => {
    const w = await withShortage();
    for (const resolution of ['written_off', 'waived'] as const) {
      await expect(
        runResolveShortage(w.dist1, { shortageId, resolution }, db),
      ).rejects.toMatchObject({
        details: { code: 'note_required' },
      });
    }
    await expect(
      runResolveShortage(w.dist1, { shortageId, resolution: 'recovered' }, db),
    ).resolves.toMatchObject({
      status: 'recovered',
    });
  });

  it('makes a cash book entry when the rep pays', async () => {
    const w = await withShortage();
    const out = await runResolveShortage(
      w.dist1,
      { shortageId, resolution: 'recovered', note: 'Paid in cash' },
      db,
    );
    expect(out.cashbookId).toBe(`shortage_recovery_${shortageId}`);
    const entry = await db.doc(`companies/${w.companyId}/cashbook/${out.cashbookId}`).get();
    expect(entry.data()).toMatchObject({
      distributorId: 'd1',
      kind: 'shortage_recovery',
      amount: 24_000,
      refType: 'repShortage',
      refId: shortageId,
    });
    expect(await qty(w, 'v1', 'p1')).toBe(0);
  });

  it('is idempotent, and a shortage resolved one way cannot be resolved another', async () => {
    const w = await withShortage();
    await runResolveShortage(w.dist1, { shortageId, resolution: 'waived', note: 'Forgiven' }, db);
    const movements = await count(w, 'stockMovements');
    await expect(
      runResolveShortage(w.dist1, { shortageId, resolution: 'waived', note: 'Forgiven' }, db),
    ).resolves.toMatchObject({ alreadyDone: true });
    expect(await count(w, 'stockMovements')).toBe(movements);
    await expect(
      runResolveShortage(w.dist1, { shortageId, resolution: 'written_off', note: 'x' }, db),
    ).rejects.toMatchObject({ details: { code: 'wrong_status' } });
  });

  it('needs an owner or a manager above the approval value', async () => {
    const w = await withShortage({ approvalValue: 10_000 });
    await expect(
      runResolveShortage(w.dist1, { shortageId, resolution: 'written_off', note: 'Spoiled' }, db),
    ).rejects.toMatchObject({ details: { code: 'approval_required' } });
    expect(await qty(w, 'v1', 'p1')).toBe(3);
    await expect(
      runResolveShortage(w.manager, { shortageId, resolution: 'written_off', note: 'Spoiled' }, db),
    ).resolves.toMatchObject({ status: 'written_off' });
    expect(await qty(w, 'v1', 'p1')).toBe(0);
  });

  it('is for the shortage’s distributor, an owner or a manager', async () => {
    const w = await withShortage();
    await expect(
      runResolveShortage(w.dist2, { shortageId, resolution: 'waived', note: 'x' }, db),
    ).rejects.toMatchObject({ code: 'permission-denied' });
    await expect(
      runResolveShortage(w.rep, { shortageId, resolution: 'waived', note: 'x' }, db),
    ).rejects.toMatchObject({ code: 'permission-denied' });
  });

  it('resolves a cash shortage without moving stock', async () => {
    const w = await computed({
      declared: {
        stock: [
          ['p1', 10],
          ['p2', 4],
        ],
        cash: 90_000,
        cheques: 25_000,
        chequeCount: 1,
      },
    });
    await runApproveClosing(w.dist1, { closingId: CLOSING }, db);
    const movements = await count(w, 'stockMovements');
    const out = await runResolveShortage(
      w.dist1,
      { shortageId: `sh_${CLOSING}_cash`, resolution: 'recovered', note: 'Paid next day' },
      db,
    );
    expect(out.movementId).toBe('');
    expect(await count(w, 'stockMovements')).toBe(movements);
    const entry = await db.doc(`companies/${w.companyId}/cashbook/${out.cashbookId}`).get();
    expect(entry.get('amount')).toBe(10_000);
  });
});
