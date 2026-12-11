import { randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { HttpsError } from 'firebase-functions/v2/https';
import { describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { applyMovement } from '../stock/applyMovement';
import { rebuildLocation } from '../stock/recalcBalances';
import { runApproveGrn, runCancelGrn, runRejectGrn, runSendGrn } from './handlers';

const db = adminDb();

type World = {
  companyId: string;
  grnId: string;
  owner: Caller;
  store: Caller;
  dist1: Caller;
  dist2: Caller;
};

type Options = {
  mode?: 'principal' | 'direct';
  allowNegativeStock?: boolean;
  smsEnabled?: boolean;
  /** Stock in store s1 per product. */
  stock?: Record<string, number>;
  /** Lines of the draft GRN: product id -> quantity. */
  lines?: Record<string, number>;
  distributorId?: string;
};

function caller(
  companyId: string,
  role: Caller['role'],
  uid: string,
  distributorId: string | null,
): Caller {
  return { uid, companyId, role, distributorId };
}

/** A company with a store, two distributors, two products, stock and one draft GRN. */
async function world(options: Options = {}): Promise<World> {
  const mode = options.mode ?? 'principal';
  const companyId = `co-${randomUUID()}`;
  const grnId = `g${randomUUID().slice(0, 8)}`;
  const company = db.doc(`companies/${companyId}`);
  await company.set({
    name: 'Test Co',
    settings: {
      mode,
      allowNegativeStock: options.allowNegativeStock ?? false,
      smsEnabled: options.smsEnabled ?? false,
      smsGrnSent: options.smsEnabled ?? false,
      grnPrefix: 'GRN',
    },
  });
  await company.collection('stores').doc('s1').set({ name: 'Main', active: true });
  for (const id of mode === 'direct' ? [] : ['d1', 'd2']) {
    await company
      .collection('distributors')
      .doc(id)
      .set({ name: `Distributor ${id}`, active: true, smsNumber: '+94771234567', phone: '' });
  }
  const stock = options.stock ?? { p1: 100, p2: 50 };
  for (const productId of ['p1', 'p2']) {
    await company
      .collection('products')
      .doc(productId)
      .set({ name: `Product ${productId}`, active: true });
  }
  for (const [productId, qty] of Object.entries(stock)) {
    await company.collection('stockBalances').doc(`store_s1_${productId}`).set({
      productId,
      location: 'store_s1',
      locationType: 'store',
      locationId: 's1',
      distributorId: null,
      qty,
    });
  }
  const lines = options.lines ?? { p1: 30, p2: 10 };
  await company
    .collection('grns')
    .doc(grnId)
    .set({
      status: 'draft',
      distributorId: options.distributorId ?? (mode === 'direct' ? 'self' : 'd1'),
      fromStoreId: 's1',
      notes: '',
      vehicleNo: 'WP CAB-1234',
      driverName: 'Nimal',
      createdBy: 'owner-1',
      createdAt: FieldValue.serverTimestamp(),
      items: Object.entries(lines).map(([productId, qtySent]) => ({
        productId,
        code: productId.toUpperCase(),
        name: `Product ${productId}`,
        packSize: 12,
        baseUnit: 'pcs',
        qtySent,
        qtyReceived: null,
        unitPrice: 10_000,
        shortageAction: null,
        reason: '',
      })),
    });
  return {
    companyId,
    grnId,
    owner: caller(companyId, 'owner', 'owner-1', null),
    store: caller(companyId, 'store', 'store-1', null),
    dist1: caller(companyId, 'distributor', 'dist-user-1', mode === 'direct' ? 'self' : 'd1'),
    dist2: caller(companyId, 'distributor', 'dist-user-2', 'd2'),
  };
}

async function qty(w: World, location: string, productId = 'p1'): Promise<number | null> {
  const snap = await db
    .doc(`companies/${w.companyId}/stockBalances/${location}_${productId}`)
    .get();
  return snap.exists ? (snap.get('qty') as number) : null;
}

async function grn(w: World) {
  return (await db.doc(`companies/${w.companyId}/grns/${w.grnId}`).get()).data() ?? {};
}

type PostedMovement = { id: string; type?: string } & Record<string, unknown>;

async function movements(w: World): Promise<PostedMovement[]> {
  const snap = await db
    .collection(`companies/${w.companyId}/stockMovements`)
    .where('refId', '==', w.grnId)
    .get();
  return snap.docs.map((doc) => ({ id: doc.id, ...doc.data() }));
}

async function rejectsWith(promise: Promise<unknown>, code: string): Promise<HttpsError> {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(HttpsError);
  expect((error as HttpsError).code).toBe(code);
  return error as HttpsError;
}

const ref = (w: World) => ({ grnId: w.grnId });

describe('sendGrn', () => {
  it('numbers the GRN, moves stock from the store to transit and posts grn_out', async () => {
    const w = await world();
    const result = await runSendGrn(w.owner, ref(w), db);
    expect(result).toEqual({
      grnId: w.grnId,
      grnNo: 'GRN-000001',
      status: 'sent',
      alreadyDone: false,
    });

    expect(await qty(w, 'store_s1', 'p1')).toBe(70);
    expect(await qty(w, 'store_s1', 'p2')).toBe(40);
    expect(await qty(w, `transit_${w.grnId}`, 'p1')).toBe(30);
    expect(await qty(w, `transit_${w.grnId}`, 'p2')).toBe(10);

    const data = await grn(w);
    expect(data).toMatchObject({ status: 'sent', grnNo: 'GRN-000001', sentBy: 'owner-1' });
    expect(data.sentAt).toBeDefined();

    const posted = await movements(w);
    expect(posted).toHaveLength(2);
    expect(posted[0]).toMatchObject({
      type: 'grn_out',
      fromLocation: 'store_s1',
      refType: 'grn',
      refNo: 'GRN-000001',
      distributorId: 'd1',
    });
    const balance = await db
      .doc(`companies/${w.companyId}/stockBalances/transit_${w.grnId}_p1`)
      .get();
    expect(balance.data()).toMatchObject({ locationType: 'transit', distributorId: 'd1' });
  });

  it('is a no-op the second time and does not use another number', async () => {
    const w = await world();
    await runSendGrn(w.owner, ref(w), db);
    const again = await runSendGrn(w.store, ref(w), db);
    expect(again).toMatchObject({ status: 'sent', alreadyDone: true, grnNo: 'GRN-000001' });
    expect(await qty(w, 'store_s1', 'p1')).toBe(70);
    expect(await movements(w)).toHaveLength(2);
    const counter = await db.doc(`companies/${w.companyId}/counters/grn`).get();
    expect(counter.get('value')).toBe(1);
  });

  it('gives each GRN of a company the next number', async () => {
    const w = await world();
    const other = `g${randomUUID().slice(0, 8)}`;
    const source = await db.doc(`companies/${w.companyId}/grns/${w.grnId}`).get();
    await db.doc(`companies/${w.companyId}/grns/${other}`).set(source.data() ?? {});
    const [a, b] = await Promise.all([
      runSendGrn(w.owner, { grnId: w.grnId }, db),
      runSendGrn(w.owner, { grnId: other }, db),
    ]);
    expect([a.grnNo, b.grnNo].sort()).toEqual(['GRN-000001', 'GRN-000002']);
  });

  it('refuses when the store lacks stock and changes nothing', async () => {
    const w = await world({ stock: { p1: 100, p2: 4 } });
    const error = await rejectsWith(runSendGrn(w.owner, ref(w), db), 'failed-precondition');
    expect(error.details).toMatchObject({
      code: 'insufficient_stock',
      shortages: [{ productId: 'p2', available: 4, requested: 10 }],
    });
    expect((await grn(w)).status).toBe('draft');
    expect(await qty(w, 'store_s1', 'p1')).toBe(100);
    expect(await movements(w)).toHaveLength(0);
    expect((await db.doc(`companies/${w.companyId}/counters/grn`).get()).exists).toBe(false);
  });

  it('lets stock go negative only when the company allows it', async () => {
    const w = await world({ stock: { p1: 5, p2: 50 }, allowNegativeStock: true });
    await runSendGrn(w.owner, ref(w), db);
    expect(await qty(w, 'store_s1', 'p1')).toBe(-25);
  });

  it('is limited to company staff, and to the distributor itself only in direct mode', async () => {
    const w = await world();
    await rejectsWith(runSendGrn(w.dist1, ref(w), db), 'permission-denied');
    await rejectsWith(
      runSendGrn(caller(w.companyId, 'rep', 'rep-1', 'd1'), ref(w), db),
      'permission-denied',
    );
    expect((await grn(w)).status).toBe('draft');
  });

  it('does not reach into another company', async () => {
    const w = await world();
    const stranger = caller(`co-${randomUUID()}`, 'owner', 'x', null);
    await rejectsWith(runSendGrn(stranger, ref(w), db), 'not-found');
  });

  it('refuses an inactive distributor or a missing product', async () => {
    const w = await world();
    await db.doc(`companies/${w.companyId}/distributors/d1`).update({ active: false });
    await rejectsWith(runSendGrn(w.owner, ref(w), db), 'failed-precondition');
    await db.doc(`companies/${w.companyId}/distributors/d1`).update({ active: true });
    await db.doc(`companies/${w.companyId}/products/p2`).delete();
    await rejectsWith(runSendGrn(w.owner, ref(w), db), 'failed-precondition');
  });

  it('queues the SMS when it is switched on, and never fails the send because of it', async () => {
    const on = await world({ smsEnabled: true });
    await runSendGrn(on.owner, ref(on), db);
    const sms = await db.doc(`companies/${on.companyId}/smsOutbox/grn_${on.grnId}_sent`).get();
    expect(sms.data()).toMatchObject({
      to: '+94771234567',
      text: 'GRN GRN-000001 sent, 2 items',
      status: 'queued',
    });

    const off = await world({ smsEnabled: false });
    await runSendGrn(off.owner, ref(off), db);
    const none = await db.collection(`companies/${off.companyId}/smsOutbox`).get();
    expect(none.empty).toBe(true);

    const broken = await world({ smsEnabled: true });
    const result = await runSendGrn(broken.owner, ref(broken), db, {
      sms: () => Promise.reject(new Error('gateway down')),
    });
    expect(result.status).toBe('sent');
  });
});

describe('approveGrn', () => {
  it('moves the goods from transit to the distributor warehouse (grn_in)', async () => {
    const w = await world();
    await runSendGrn(w.owner, ref(w), db);
    const result = await runApproveGrn(w.dist1, ref(w), db);
    expect(result).toMatchObject({ status: 'approved', alreadyDone: false });

    expect(await qty(w, `transit_${w.grnId}`, 'p1')).toBe(0);
    expect(await qty(w, 'dist_d1', 'p1')).toBe(30);
    expect(await qty(w, 'dist_d1', 'p2')).toBe(10);
    expect(await qty(w, 'store_s1', 'p1')).toBe(70);

    const data = await grn(w);
    expect(data).toMatchObject({
      status: 'approved',
      approvedBy: 'dist-user-1',
      discrepancy: { hasDiscrepancy: false, qtyShort: 0 },
    });
    expect((data.items as { qtyReceived: number }[]).map((i) => i.qtyReceived)).toEqual([30, 10]);
    expect((await movements(w)).filter((m) => m.type === 'grn_in')).toHaveLength(2);
  });

  it('returns a shortage to the store when the distributor chooses return', async () => {
    const w = await world();
    await runSendGrn(w.owner, ref(w), db);
    await runApproveGrn(
      w.dist1,
      {
        grnId: w.grnId,
        lines: [{ productId: 'p1', qtyReceived: 20, reason: 'Box torn', shortageAction: 'return' }],
      },
      db,
    );
    expect(await qty(w, 'dist_d1', 'p1')).toBe(20);
    expect(await qty(w, 'store_s1', 'p1')).toBe(80);
    expect(await qty(w, `transit_${w.grnId}`, 'p1')).toBe(0);
    // p2 had no line: received in full.
    expect(await qty(w, 'dist_d1', 'p2')).toBe(10);

    const data = await grn(w);
    expect(data.discrepancy).toMatchObject({
      hasDiscrepancy: true,
      qtyShort: 10,
      qtyReturned: 10,
      qtyWrittenOff: 0,
      valueShort: 100_000,
    });
    const returned = (await movements(w)).find((m) => m.id.endsWith('_sh_0'));
    expect(returned).toMatchObject({ type: 'return', toLocation: 'store_s1', note: 'Box torn' });
  });

  it('writes off a shortage as a loss when chosen', async () => {
    const w = await world();
    await runSendGrn(w.owner, ref(w), db);
    await runApproveGrn(
      w.dist1,
      {
        grnId: w.grnId,
        lines: [
          { productId: 'p1', qtyReceived: 25, reason: 'Lost on road', shortageAction: 'writeOff' },
        ],
      },
      db,
    );
    expect(await qty(w, 'dist_d1', 'p1')).toBe(25);
    expect(await qty(w, 'store_s1', 'p1')).toBe(70);
    expect(await qty(w, `transit_${w.grnId}`, 'p1')).toBe(0);
    const loss = (await movements(w)).find((m) => m.id.endsWith('_sh_0'));
    expect(loss).toMatchObject({ type: 'damage', toLocation: null, qty: 5 });
    expect((await grn(w)).discrepancy).toMatchObject({ qtyWrittenOff: 5, qtyReturned: 0 });
  });

  it('is a no-op the second time, even with different quantities', async () => {
    const w = await world();
    await runSendGrn(w.owner, ref(w), db);
    await runApproveGrn(w.dist1, ref(w), db);
    const before = (await movements(w)).length;

    const again = await runApproveGrn(
      w.dist1,
      {
        grnId: w.grnId,
        lines: [{ productId: 'p1', qtyReceived: 1, reason: 'x', shortageAction: 'writeOff' }],
      },
      db,
    );
    expect(again).toMatchObject({ status: 'approved', alreadyDone: true });
    expect(await qty(w, 'dist_d1', 'p1')).toBe(30);
    expect(await qty(w, 'store_s1', 'p1')).toBe(70);
    expect((await movements(w)).length).toBe(before);
  });

  it('applies only once when two approvals arrive at the same time', async () => {
    const w = await world();
    await runSendGrn(w.owner, ref(w), db);
    const results = await Promise.all([
      runApproveGrn(w.dist1, ref(w), db),
      runApproveGrn(w.dist1, ref(w), db),
      runApproveGrn(w.dist1, ref(w), db),
    ]);
    expect(results.filter((r) => !r.alreadyDone)).toHaveLength(1);
    expect(await qty(w, 'dist_d1', 'p1')).toBe(30);
    expect(await qty(w, `transit_${w.grnId}`, 'p1')).toBe(0);
  });

  it('cannot be approved by another distributor, or by company staff', async () => {
    const w = await world();
    await runSendGrn(w.owner, ref(w), db);
    await rejectsWith(runApproveGrn(w.dist2, ref(w), db), 'permission-denied');
    await rejectsWith(runApproveGrn(w.owner, ref(w), db), 'permission-denied');
    await rejectsWith(runApproveGrn(w.store, ref(w), db), 'permission-denied');
    await rejectsWith(
      runApproveGrn(caller(w.companyId, 'distributor', 'u', null), ref(w), db),
      'permission-denied',
    );
    expect((await grn(w)).status).toBe('sent');
    expect(await qty(w, 'dist_d2', 'p1')).toBeNull();
    expect(await qty(w, `transit_${w.grnId}`, 'p1')).toBe(30);
  });

  it('refuses invalid counts and changes nothing', async () => {
    const w = await world();
    await runSendGrn(w.owner, ref(w), db);
    const noReason = await rejectsWith(
      runApproveGrn(w.dist1, { grnId: w.grnId, lines: [{ productId: 'p1', qtyReceived: 29 }] }, db),
      'invalid-argument',
    );
    expect(noReason.details).toMatchObject({ code: 'invalid_receipt' });
    await rejectsWith(
      runApproveGrn(w.dist1, { grnId: w.grnId, lines: [{ productId: 'p1', qtyReceived: 31 }] }, db),
      'invalid-argument',
    );
    expect((await grn(w)).status).toBe('sent');
    expect(await qty(w, `transit_${w.grnId}`, 'p1')).toBe(30);
  });

  it('cannot approve a draft, a rejected or a cancelled GRN', async () => {
    const draft = await world();
    await rejectsWith(runApproveGrn(draft.dist1, ref(draft), db), 'failed-precondition');

    const rejected = await world();
    await runSendGrn(rejected.owner, ref(rejected), db);
    await runRejectGrn(rejected.dist1, { grnId: rejected.grnId, reason: 'Wrong' }, db);
    await rejectsWith(runApproveGrn(rejected.dist1, ref(rejected), db), 'failed-precondition');

    const cancelled = await world();
    await runSendGrn(cancelled.owner, ref(cancelled), db);
    await runCancelGrn(cancelled.owner, ref(cancelled), db);
    await rejectsWith(runApproveGrn(cancelled.dist1, ref(cancelled), db), 'failed-precondition');
  });
});

describe('rejectGrn', () => {
  it('returns everything from transit to the store', async () => {
    const w = await world();
    await runSendGrn(w.owner, ref(w), db);
    const result = await runRejectGrn(w.dist1, { grnId: w.grnId, reason: 'Wrong products' }, db);
    expect(result).toMatchObject({ status: 'rejected', alreadyDone: false });
    expect(await qty(w, 'store_s1', 'p1')).toBe(100);
    expect(await qty(w, 'store_s1', 'p2')).toBe(50);
    expect(await qty(w, `transit_${w.grnId}`, 'p1')).toBe(0);
    expect(await qty(w, 'dist_d1', 'p1')).toBeNull();
    expect(await grn(w)).toMatchObject({ status: 'rejected', rejectReason: 'Wrong products' });
  });

  it('needs a reason, an owning distributor and a sent GRN; and repeating it is a no-op', async () => {
    const w = await world();
    await rejectsWith(runRejectGrn(w.dist1, ref(w), db), 'invalid-argument');
    await rejectsWith(
      runRejectGrn(w.dist1, { grnId: w.grnId, reason: 'x' }, db),
      'failed-precondition',
    );
    await runSendGrn(w.owner, ref(w), db);
    await rejectsWith(
      runRejectGrn(w.dist2, { grnId: w.grnId, reason: 'x' }, db),
      'permission-denied',
    );
    await rejectsWith(
      runRejectGrn(w.owner, { grnId: w.grnId, reason: 'x' }, db),
      'permission-denied',
    );
    await runRejectGrn(w.dist1, { grnId: w.grnId, reason: 'x' }, db);
    const again = await runRejectGrn(w.dist1, { grnId: w.grnId, reason: 'x' }, db);
    expect(again.alreadyDone).toBe(true);
    expect(await qty(w, 'store_s1', 'p1')).toBe(100);
  });

  it('cannot reject an approved GRN', async () => {
    const w = await world();
    await runSendGrn(w.owner, ref(w), db);
    await runApproveGrn(w.dist1, ref(w), db);
    await rejectsWith(
      runRejectGrn(w.dist1, { grnId: w.grnId, reason: 'x' }, db),
      'failed-precondition',
    );
  });
});

describe('cancelGrn', () => {
  it('reverses the transit movements of a sent GRN', async () => {
    const w = await world();
    await runSendGrn(w.owner, ref(w), db);
    const result = await runCancelGrn(w.store, { grnId: w.grnId, reason: 'Sent by mistake' }, db);
    expect(result).toMatchObject({ status: 'cancelled', alreadyDone: false });
    expect(await qty(w, 'store_s1', 'p1')).toBe(100);
    expect(await qty(w, `transit_${w.grnId}`, 'p1')).toBe(0);
    expect(await grn(w)).toMatchObject({ status: 'cancelled', cancelReason: 'Sent by mistake' });
  });

  it('cancels a draft without moving stock, and keeps its record', async () => {
    const w = await world();
    await runCancelGrn(w.owner, ref(w), db);
    expect((await grn(w)).status).toBe('cancelled');
    expect(await qty(w, 'store_s1', 'p1')).toBe(100);
    expect(await movements(w)).toHaveLength(0);
  });

  it('refuses once approved, and is a no-op when repeated', async () => {
    const w = await world();
    await runSendGrn(w.owner, ref(w), db);
    await runApproveGrn(w.dist1, ref(w), db);
    await rejectsWith(runCancelGrn(w.owner, ref(w), db), 'failed-precondition');
    expect(await qty(w, 'dist_d1', 'p1')).toBe(30);

    const other = await world();
    await runSendGrn(other.owner, ref(other), db);
    await runCancelGrn(other.owner, ref(other), db);
    expect((await runCancelGrn(other.owner, ref(other), db)).alreadyDone).toBe(true);
    expect(await qty(other, 'store_s1', 'p1')).toBe(100);
  });

  it('is for company staff only', async () => {
    const w = await world();
    await runSendGrn(w.owner, ref(w), db);
    await rejectsWith(runCancelGrn(w.dist1, ref(w), db), 'permission-denied');
    expect((await grn(w)).status).toBe('sent');
  });

  it('loses the race cleanly against an approval', async () => {
    const w = await world();
    await runSendGrn(w.owner, ref(w), db);
    const settled = await Promise.allSettled([
      runApproveGrn(w.dist1, ref(w), db),
      runCancelGrn(w.owner, ref(w), db),
    ]);
    expect(settled.filter((s) => s.status === 'fulfilled')).toHaveLength(1);
    const status = (await grn(w)).status;
    expect(['approved', 'cancelled']).toContain(status);
    expect(await qty(w, `transit_${w.grnId}`, 'p1')).toBe(0);
    const total = (await qty(w, 'store_s1', 'p1'))! + ((await qty(w, 'dist_d1', 'p1')) ?? 0);
    expect(total).toBe(100);
  });
});

describe('direct mode', () => {
  it('approves the GRN at once and moves the goods into the company warehouse', async () => {
    const w = await world({ mode: 'direct' });
    const result = await runSendGrn(w.dist1, ref(w), db);
    expect(result).toMatchObject({ status: 'approved', alreadyDone: false });
    expect(await qty(w, 'store_s1', 'p1')).toBe(70);
    expect(await qty(w, `transit_${w.grnId}`, 'p1')).toBe(0);
    expect(await qty(w, 'dist_self', 'p1')).toBe(30);
    expect(await grn(w)).toMatchObject({
      status: 'approved',
      approvedBy: 'system',
      autoApproved: true,
    });
  });

  it('only accepts the self distributor', async () => {
    const w = await world({ mode: 'direct', distributorId: 'd1' });
    await rejectsWith(runSendGrn(w.owner, ref(w), db), 'invalid-argument');
  });
});

describe('the books stay consistent', () => {
  it('leaves nothing in transit after any ending, and a rebuild finds nothing to correct', async () => {
    const w = await world();
    await runSendGrn(w.owner, ref(w), db);
    await runApproveGrn(
      w.dist1,
      {
        grnId: w.grnId,
        lines: [{ productId: 'p1', qtyReceived: 10, reason: 'Short', shortageAction: 'return' }],
      },
      db,
    );
    for (const location of ['store_s1', 'dist_d1', `transit_${w.grnId}`]) {
      const rebuilt = await rebuildLocation(w.companyId, location, db);
      // The store balances were seeded directly, without movements, so only compare the others.
      if (location !== 'store_s1') expect(rebuilt.corrected).toBe(0);
    }
    expect(await qty(w, `transit_${w.grnId}`, 'p1')).toBe(0);
    expect(await qty(w, `transit_${w.grnId}`, 'p2')).toBe(0);
  });

  it('is not applied a second time by the movement trigger', async () => {
    const w = await world();
    await runSendGrn(w.owner, ref(w), db);
    const result = await applyMovement(w.companyId, `grn_${w.grnId}_out_0`, db);
    expect(result.status).toBe('duplicate');
    expect(await qty(w, 'store_s1', 'p1')).toBe(70);
  });
});
