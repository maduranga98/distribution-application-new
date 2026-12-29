import { randomUUID } from 'node:crypto';
import type { HttpsError } from 'firebase-functions/v2/https';
import { describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { runCancelPurchaseReceipt } from './cancel';
import { runClosePurchaseOrder, runSavePurchaseOrder } from './orders';
import { runReceivePurchase } from './receive';

const db = adminDb();

async function world() {
  const companyId = `co-${randomUUID()}`;
  const co = db.doc(`companies/${companyId}`);
  await co.set({ settings: { mode: 'principal', vatRate: 18 } });
  await co.collection('stores').doc('s1').set({ name: 'Main', active: true });
  await co.collection('suppliers').doc('v1').set({ name: 'Lanka', paymentTermsDays: 30 });
  await co.collection('rawMaterials').doc('m1').set({ name: 'Sugar', unit: 'kg', cost: 100 });
  await co.collection('products').doc('p1').set({ name: 'Soap', baseUnit: 'pcs', cost: 50 });
  const caller = (role: Caller['role']): Caller => ({
    uid: `${role}-user`,
    companyId,
    role,
    distributorId: null,
  });
  return { co, caller };
}

/** 10 kg of sugar at Rs. 200 a kg and 24 soaps at Rs. 1, plus VAT. */
const order = (orderId: string) => ({
  orderId,
  supplierId: 'v1',
  date: '2026-01-05',
  addVat: true,
  lines: [
    { kind: 'material', itemId: 'm1', qty: 10_000, unitPrice: 20_000 },
    { kind: 'product', itemId: 'p1', qty: 24, unitPrice: 100 },
  ],
});

const receive = (orderId: string, lines: { index: number; qty: number }[]) => ({
  requestId: randomUUID(),
  orderId,
  storeId: 's1',
  date: '2026-01-10',
  lines,
});

const code = (promise: Promise<unknown>) =>
  promise.then(
    () => 'ok',
    (error: HttpsError) => error.code,
  );

describe('purchasing', () => {
  it('receives into stock, sets the cost and records one bill', async () => {
    const { co, caller } = await world();
    const { poNo } = await runSavePurchaseOrder(caller('owner'), order('o1'));
    expect(poNo).toBe('PO-000001');

    const input = receive('o1', [
      { index: 0, qty: 4000 },
      { index: 1, qty: 24 },
    ]);
    const first = await runReceivePurchase(caller('store'), input);
    const again = await runReceivePurchase(caller('store'), input);
    expect(first.receiptNo).toBe('PR-000001');
    expect(again.noop).toBe(true);

    expect((await co.collection('materialBalances').doc('s1_m1').get()).get('qty')).toBe(4000);
    expect((await co.collection('rawMaterials').doc('m1').get()).get('cost')).toBe(20_000);
    const movement = await co.collection('stockMovements').doc(`pur_${input.requestId}_1`).get();
    expect(movement.data()).toMatchObject({ type: 'purchase', toLocation: 'store_s1', qty: 24 });
    const bill = await co.collection('companyEntries').doc(`pur_${input.requestId}`).get();
    // 4 kg at 20,000 plus 24 at 100 is 82,400, and 18% VAT is 14,832.
    expect(bill.data()).toMatchObject({
      kind: 'expense',
      category: 'stock_purchase',
      accountId: '',
      amount: 97_232,
      vat: 14_832,
      dueDate: '2026-02-09',
    });
    expect((await co.collection('purchaseOrders').doc('o1').get()).get('status')).toBe('partial');
  });

  it('refuses more than was ordered, and changes after goods arrive', async () => {
    const { caller } = await world();
    await runSavePurchaseOrder(caller('owner'), order('o1'));
    await runReceivePurchase(caller('owner'), receive('o1', [{ index: 1, qty: 20 }]));
    expect(
      await code(runReceivePurchase(caller('owner'), receive('o1', [{ index: 1, qty: 5 }]))),
    ).toBe('failed-precondition');
    expect(await code(runSavePurchaseOrder(caller('owner'), order('o1')))).toBe(
      'failed-precondition',
    );
    expect((await runClosePurchaseOrder(caller('manager'), { orderId: 'o1' })).status).toBe(
      'closed',
    );
  });

  it('keeps the store from ordering and from cancelling', async () => {
    const { caller } = await world();
    expect(await code(runSavePurchaseOrder(caller('store'), order('o1')))).toBe(
      'permission-denied',
    );
    expect(
      await code(runCancelPurchaseReceipt(caller('store'), { receiptId: 'x', reason: 'r' })),
    ).toBe('permission-denied');
  });

  it('cancels a receipt: stock back out, order reopened and the bill reversed', async () => {
    const { co, caller } = await world();
    await runSavePurchaseOrder(caller('owner'), order('o1'));
    const input = receive('o1', [{ index: 0, qty: 10_000 }]);
    const { receiptId } = await runReceivePurchase(caller('owner'), input);
    await runCancelPurchaseReceipt(caller('owner'), { receiptId, reason: 'Wrong delivery' });

    expect((await co.collection('materialBalances').doc('s1_m1').get()).get('qty')).toBe(0);
    expect((await co.collection('purchaseOrders').doc('o1').get()).get('status')).toBe('open');
    const reversal = await co.collection('companyEntries').doc(`rev_pur_${receiptId}`).get();
    expect(reversal.get('amount')).toBe(-236_000);
  });

  it('does not cancel a paid receipt or goods that are gone', async () => {
    const { co, caller } = await world();
    await runSavePurchaseOrder(caller('owner'), order('o1'));
    const { receiptId } = await runReceivePurchase(
      caller('owner'),
      receive('o1', [{ index: 0, qty: 10_000 }]),
    );
    const cancel = () =>
      code(runCancelPurchaseReceipt(caller('owner'), { receiptId, reason: 'x' }));
    await co.collection('companyEntries').doc(`pay_pur_${receiptId}`).set({ kind: 'payment' });
    expect(await cancel()).toBe('failed-precondition');
    await co.collection('companyEntries').doc(`pay_pur_${receiptId}`).delete();
    await co.collection('materialBalances').doc('s1_m1').update({ qty: 9_000 });
    expect(await cancel()).toBe('failed-precondition');
  });
});
