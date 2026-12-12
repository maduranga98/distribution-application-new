import { randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import { applyMovement } from './applyMovement';
import { createInvoiceMovements } from './invoices';
import { rebuildLocation } from './recalcBalances';

type Seed = {
  type?: string;
  productId?: string;
  qty: number;
  fromLocation: string | null;
  toLocation: string | null;
  distributorId?: string | null;
};

async function newCompany(allowNegativeStock = false): Promise<string> {
  const companyId = `co-${randomUUID()}`;
  await adminDb().doc(`companies/${companyId}`).set({ settings: { allowNegativeStock } });
  return companyId;
}

async function addMovement(companyId: string, seed: Seed, id = randomUUID()): Promise<string> {
  await adminDb()
    .doc(`companies/${companyId}/stockMovements/${id}`)
    .set({
      type: 'adjustment',
      productId: 'p1',
      refType: 'manual',
      refId: '',
      note: 'test',
      createdBy: 'tester',
      distributorId: null,
      createdAt: FieldValue.serverTimestamp(),
      ...seed,
    });
  return id;
}

async function qtyOf(
  companyId: string,
  location: string,
  productId = 'p1',
): Promise<number | null> {
  const snap = await adminDb()
    .doc(`companies/${companyId}/stockBalances/${location}_${productId}`)
    .get();
  return snap.exists ? (snap.get('qty') as number) : null;
}

/**
 * Like the trigger (retry: true): a transaction that lost too many races to
 * other transactions on the same balance is simply run again. The processed
 * marker makes the repeat harmless.
 */
async function applyWithRetry(companyId: string, id: string, db = adminDb()) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await applyMovement(companyId, id, db);
    } catch (error) {
      if (attempt >= 10) throw error;
    }
  }
}

/** The functions emulator may apply movements too, so wait for the expected value. */
async function waitForQty(
  companyId: string,
  location: string,
  expected: number,
  productId = 'p1',
): Promise<void> {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    if ((await qtyOf(companyId, location, productId)) === expected) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  expect(await qtyOf(companyId, location, productId)).toBe(expected);
}

describe('applyMovement (Firestore emulator)', () => {
  it('keeps the balance exact under concurrent movements', async () => {
    const companyId = await newCompany();
    const db = adminDb();
    // 100 already in the store, then 8 openings of 10 into it and 8 loads of 3 out of
    // it (to a vehicle) all at once: every load and opening touches the same store balance.
    const first = await addMovement(companyId, {
      type: 'opening',
      qty: 100,
      fromLocation: null,
      toLocation: 'store_s1',
    });
    await applyWithRetry(companyId, first, db);

    const ids: string[] = [];
    for (let i = 0; i < 8; i += 1) {
      ids.push(
        await addMovement(companyId, {
          type: 'opening',
          qty: 10,
          fromLocation: null,
          toLocation: 'store_s1',
        }),
      );
      ids.push(
        await addMovement(companyId, {
          type: 'load',
          qty: 3,
          fromLocation: 'store_s1',
          toLocation: 'veh1',
          distributorId: 'd1',
        }),
      );
    }
    await Promise.all(ids.map((id) => applyWithRetry(companyId, id, db)));
    await waitForQty(companyId, 'store_s1', 100 + 8 * 10 - 8 * 3);
    await waitForQty(companyId, 'veh1', 8 * 3);

    const vehicle = await db.doc(`companies/${companyId}/stockBalances/veh1_p1`).get();
    expect(vehicle.data()).toMatchObject({
      productId: 'p1',
      location: 'veh1',
      locationType: 'vehicle',
      distributorId: 'd1',
    });
    const store = await db.doc(`companies/${companyId}/stockBalances/store_s1_p1`).get();
    expect(store.get('distributorId')).toBeNull();
  }, 120_000);

  it('does not double count a retried movement', async () => {
    const companyId = await newCompany();
    const id = await addMovement(companyId, {
      type: 'opening',
      qty: 7,
      fromLocation: null,
      toLocation: 'store_s1',
    });
    const results = await Promise.all([1, 2, 3, 4].map(() => applyMovement(companyId, id)));
    // One call (or the trigger) applied it; every other call saw the marker.
    expect(results.filter((r) => r.status === 'applied').length).toBeLessThanOrEqual(1);
    expect(results.every((r) => r.status === 'applied' || r.status === 'duplicate')).toBe(true);

    expect((await applyMovement(companyId, id)).status).toBe('duplicate');
    await waitForQty(companyId, 'store_s1', 7);
    const marker = await adminDb().doc(`companies/${companyId}/stockProcessed/${id}`).get();
    expect(marker.get('status')).toBe('applied');
  });

  it('rejects a movement that would go negative and records it for review', async () => {
    const companyId = await newCompany(false);
    const open = await addMovement(companyId, {
      type: 'opening',
      qty: 5,
      fromLocation: null,
      toLocation: 'store_s1',
    });
    await applyMovement(companyId, open);
    const load = await addMovement(companyId, {
      type: 'load',
      qty: 8,
      fromLocation: 'store_s1',
      toLocation: 'veh1',
      distributorId: 'd1',
    });
    await applyMovement(companyId, load);

    expect((await applyMovement(companyId, load)).status).toBe('duplicate');
    await waitForQty(companyId, 'store_s1', 5);
    expect(await qtyOf(companyId, 'veh1')).toBeNull();
    const error = await adminDb().doc(`companies/${companyId}/stockErrors/${load}`).get();
    expect(error.data()).toMatchObject({
      reason: 'negative_stock',
      location: 'store_s1',
      available: 5,
      qty: 8,
      status: 'open',
    });
  });

  it('applies the same movement when negative stock is allowed', async () => {
    const companyId = await newCompany(true);
    const sale = await addMovement(companyId, {
      type: 'sale',
      qty: 4,
      fromLocation: 'veh1',
      toLocation: 'cust_c1',
      distributorId: 'd1',
    });
    await applyMovement(companyId, sale);
    await waitForQty(companyId, 'veh1', -4);
    expect(await qtyOf(companyId, 'cust_c1')).toBeNull();
  });

  it('refuses a vehicle going negative when negative stock is not allowed', async () => {
    const companyId = await newCompany(false);
    const sale = await addMovement(companyId, {
      type: 'sale',
      qty: 4,
      fromLocation: 'veh1',
      toLocation: 'cust_c1',
      distributorId: 'd1',
    });
    await applyMovement(companyId, sale);
    expect(await qtyOf(companyId, 'veh1')).toBeNull();
    const error = await adminDb().doc(`companies/${companyId}/stockErrors/${sale}`).get();
    expect(error.get('reason')).toBe('negative_stock');
  });

  it("applies a distributor's manual adjustment on its own vehicle", async () => {
    const companyId = await newCompany();
    await adminDb().doc(`companies/${companyId}/vehicles/veh1`).set({ distributorId: 'd1' });
    const id = await addMovement(companyId, {
      qty: 3,
      fromLocation: null,
      toLocation: 'veh1',
      distributorId: 'd1',
    });
    await applyWithRetry(companyId, id);
    await waitForQty(companyId, 'veh1', 3);
  });

  it("refuses a distributor's manual adjustment on another distributor's vehicle", async () => {
    const companyId = await newCompany();
    await adminDb().doc(`companies/${companyId}/vehicles/veh2`).set({ distributorId: 'd2' });
    for (const location of ['veh2', 'ghost']) {
      const id = await addMovement(companyId, {
        qty: 3,
        fromLocation: null,
        toLocation: location,
        distributorId: 'd1',
      });
      await applyWithRetry(companyId, id);
      expect(await qtyOf(companyId, location)).toBeNull();
      const error = await adminDb().doc(`companies/${companyId}/stockErrors/${id}`).get();
      expect(error.data()).toMatchObject({ reason: 'vehicle_not_owned', status: 'open' });
    }
  });

  it('records an invalid movement instead of applying it', async () => {
    const companyId = await newCompany();
    const id = await addMovement(companyId, { qty: 0, fromLocation: null, toLocation: 'store_s1' });
    await applyMovement(companyId, id);
    const error = await adminDb().doc(`companies/${companyId}/stockErrors/${id}`).get();
    expect(error.get('reason')).toBe('invalid_movement');
    expect(await qtyOf(companyId, 'store_s1')).toBeNull();
  });

  it('does nothing for a movement that does not exist', async () => {
    const companyId = await newCompany();
    expect((await applyMovement(companyId, 'nope')).status).toBe('missing');
  });
});

describe('createInvoiceMovements (Firestore emulator)', () => {
  async function addInvoice(companyId: string, type: 'sale' | 'return', lineCount = 3) {
    const invoiceId = randomUUID();
    await adminDb()
      .doc(`companies/${companyId}/invoices/${invoiceId}`)
      .set({
        type,
        distributorId: 'd1',
        vehicleId: 'veh1',
        customerId: 'c1',
        createdBy: 'rep1',
        createdAt: FieldValue.serverTimestamp(),
        lines: Array.from({ length: lineCount }, (_, i) => ({
          productId: `p${i + 1}`,
          qty: i + 1,
        })),
      });
    return invoiceId;
  }

  async function movementsOf(companyId: string, invoiceId: string) {
    const snap = await adminDb()
      .collection(`companies/${companyId}/stockMovements`)
      .where('refId', '==', invoiceId)
      .get();
    return snap.docs;
  }

  it('produces one movement per line, once, however often it runs', async () => {
    const companyId = await newCompany(true);
    const invoiceId = await addInvoice(companyId, 'sale');

    const runs = await Promise.all(
      [1, 2, 3].map(() => createInvoiceMovements(companyId, invoiceId)),
    );
    expect(runs.filter((r) => r.status === 'created').length).toBeLessThanOrEqual(1);
    expect((await createInvoiceMovements(companyId, invoiceId)).status).toBe('duplicate');

    // The trigger may have created them first; either way there are exactly three.
    let docs = await movementsOf(companyId, invoiceId);
    for (let attempt = 0; attempt < 50 && docs.length < 3; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      docs = await movementsOf(companyId, invoiceId);
    }
    expect(docs.map((d) => d.id).sort()).toEqual([
      `inv_${invoiceId}_0`,
      `inv_${invoiceId}_1`,
      `inv_${invoiceId}_2`,
    ]);
    expect(docs[0]?.data()).toMatchObject({
      type: 'sale',
      fromLocation: 'veh1',
      toLocation: 'cust_c1',
      refType: 'invoice',
      refId: invoiceId,
      distributorId: 'd1',
    });

    for (const doc of docs) await applyMovement(companyId, doc.id);
    await waitForQty(companyId, 'veh1', -1, 'p1');
    await waitForQty(companyId, 'veh1', -2, 'p2');
    await waitForQty(companyId, 'veh1', -3, 'p3');
  });

  it('puts returned stock back on the vehicle', async () => {
    const companyId = await newCompany(true);
    const invoiceId = await addInvoice(companyId, 'return', 1);
    await createInvoiceMovements(companyId, invoiceId);
    for (const doc of await movementsOf(companyId, invoiceId))
      await applyMovement(companyId, doc.id);
    await waitForQty(companyId, 'veh1', 1, 'p1');
  });

  it('ignores invoices that are not sales or returns', async () => {
    const companyId = await newCompany();
    const invoiceId = randomUUID();
    await adminDb()
      .doc(`companies/${companyId}/invoices/${invoiceId}`)
      .set({ type: 'quote', lines: [] });
    expect((await createInvoiceMovements(companyId, invoiceId)).status).toBe('ignored');
    expect(await movementsOf(companyId, invoiceId)).toHaveLength(0);
  });
});

describe('rebuildLocation (Firestore emulator)', () => {
  it('rebuilds a corrupted balance from the applied movements only', async () => {
    const companyId = await newCompany(false);
    const db = adminDb();
    const open = await addMovement(companyId, {
      type: 'opening',
      qty: 20,
      fromLocation: null,
      toLocation: 'store_s1',
    });
    const load = await addMovement(companyId, {
      type: 'load',
      qty: 6,
      fromLocation: 'store_s1',
      toLocation: 'veh1',
      distributorId: 'd1',
    });
    const tooMuch = await addMovement(companyId, {
      type: 'load',
      qty: 500,
      fromLocation: 'store_s1',
      toLocation: 'veh1',
      distributorId: 'd1',
    });
    for (const id of [open, load, tooMuch]) await applyMovement(companyId, id);
    await waitForQty(companyId, 'store_s1', 14);

    await db.doc(`companies/${companyId}/stockBalances/store_s1_p1`).update({ qty: 9999 });
    await db.doc(`companies/${companyId}/stockBalances/store_s1_ghost`).set({
      productId: 'ghost',
      location: 'store_s1',
      qty: 42,
    });

    const result = await rebuildLocation(companyId, 'store_s1');
    expect(result.corrected).toBe(2);
    expect(await qtyOf(companyId, 'store_s1')).toBe(14);
    expect(await qtyOf(companyId, 'store_s1', 'ghost')).toBe(0);
    expect((await rebuildLocation(companyId, 'store_s1')).corrected).toBe(0);
  });

  it('refuses a customer location', async () => {
    const companyId = await newCompany();
    await expect(rebuildLocation(companyId, 'cust_c1')).rejects.toThrow(/Not a stock location/);
  });
});
