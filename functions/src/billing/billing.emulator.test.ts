import { randomUUID } from 'node:crypto';
import { HttpsError } from 'firebase-functions/v2/https';
import { describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { runAdvanceOrder } from '../orders/advance';
import { runCancelBill } from './cancel';
import { runCreateManualBill } from './manual';
import { runResendBillNotice } from './resend';

const db = adminDb();

type World = {
  companyId: string;
  owner: Caller;
  manager: Caller;
  store: Caller;
  d1: Caller;
};

type Options = {
  mode?: 'principal' | 'direct';
  creditLimitMode?: 'warn' | 'block';
  smsEnabled?: boolean;
  distributor?: Record<string, unknown>;
};

function caller(
  companyId: string,
  role: Caller['role'],
  uid: string,
  distributorId: string | null,
): Caller {
  return { uid, companyId, role, distributorId };
}

/** A company with one distributor (10% trade discount, 30 day terms) and a VAT and a non-VAT product. */
async function world(options: Options = {}): Promise<World> {
  const companyId = `co-${randomUUID()}`;
  const company = db.doc(`companies/${companyId}`);
  await company.set({
    name: 'Ceylon Foods',
    settings: {
      mode: options.mode ?? 'principal',
      billPrefix: 'DB',
      vatRate: 18,
      defaultPaymentTermsDays: 14,
      creditLimitMode: options.creditLimitMode ?? 'warn',
      smsEnabled: options.smsEnabled ?? false,
    },
  });
  await company
    .collection('distributors')
    .doc('d1')
    .set({
      name: 'Kandy Traders',
      active: true,
      balance: 0,
      creditLimit: 0,
      tradeDiscountPercent: 10,
      paymentTermsDays: 30,
      email: '',
      phone: '',
      smsNumber: '',
      ...options.distributor,
    });
  for (const [id, vat] of [
    ['p1', true],
    ['p2', false],
  ] as const) {
    await company
      .collection('products')
      .doc(id)
      .set({
        code: id.toUpperCase(),
        name: `Product ${id}`,
        packSize: 12,
        baseUnit: 'pcs',
        companyPrice: 10_000,
        vatApplicable: vat,
        active: true,
      });
  }
  return {
    companyId,
    owner: caller(companyId, 'owner', 'owner-1', null),
    manager: caller(companyId, 'manager', 'manager-1', null),
    store: caller(companyId, 'store', 'store-1', null),
    d1: caller(companyId, 'distributor', 'dist-user-1', 'd1'),
  };
}

const company = (w: World) => db.doc(`companies/${w.companyId}`);
const invoice = async (w: World, id: string) =>
  (await company(w).collection('invoices').doc(id).get()).data();
const distributorBalance = async (w: World) =>
  (await company(w).collection('distributors').doc('d1').get()).get('balance') as number;
const auditEntries = async (w: World, what: string) =>
  (await company(w).collection('auditLog').where('what', '==', what).get()).docs.map((doc) =>
    doc.data(),
  );

async function failure(promise: Promise<unknown>): Promise<HttpsError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HttpsError) return error;
    throw error;
  }
  throw new Error('expected the call to fail');
}

function detailsOf(error: HttpsError): Record<string, unknown> {
  return (error.details ?? {}) as Record<string, unknown>;
}

/** An order that the store has set, ready to be billed. */
async function setOrder(
  w: World,
  quantities: Record<string, number> = { p1: 30, p2: 10 },
): Promise<string> {
  const id = `order-${randomUUID()}`;
  const items = Object.entries(quantities).map(([productId, qty]) => ({
    productId,
    code: productId.toUpperCase(),
    name: `Product ${productId}`,
    packSize: 12,
    baseUnit: 'pcs',
    vatApplicable: productId === 'p1',
    qtyOrdered: Math.max(qty, 1),
    qtyAccepted: Math.max(qty, 1),
    qtySet: qty,
    unitPrice: 8_000,
  }));
  await company(w).collection('orders').doc(id).set({
    orderNo: 'ORD-000123',
    status: 'set',
    distributorId: 'd1',
    distributorName: 'Kandy Traders',
    storeId: 's1',
    billId: null,
    grnId: null,
    items,
    statusHistory: [],
  });
  return id;
}

const manualLines = [
  { productId: 'p1', qty: 10, unitPrice: 10_000, lineDiscount: 0 },
  { productId: 'p2', qty: 5, unitPrice: 2_000, lineDiscount: 0 },
];

function manual(w: World, who: Caller = w.owner, extra: Record<string, unknown> = {}) {
  return runCreateManualBill(
    who,
    { distributorId: 'd1', clientRef: randomUUID(), note: '', lines: manualLines, ...extra },
    db,
  );
}

describe('billing an order', () => {
  it('creates the bill at invoices/{billNo} and moves the balance', async () => {
    const w = await world();
    const orderId = await setOrder(w);
    const result = await runAdvanceOrder(w.owner, { action: 'bill', orderId }, db);

    expect(result).toMatchObject({ status: 'billed', billId: 'DB-000001', billNo: 'DB-000001' });
    const bill = await invoice(w, 'DB-000001');
    // p1: 30 x 80.00 = 2,400.00 (VAT); p2: 10 x 80.00 = 800.00 (no VAT)
    // 3,200.00 less 10% = 2,880.00; the VAT line carries 2,400/3,200 of the 320.00 discount.
    expect(bill).toMatchObject({
      type: 'distributor_sale',
      billNo: 'DB-000001',
      distributorId: 'd1',
      orderId,
      orderNo: 'ORD-000123',
      vatRate: 18,
      tradeDiscountPercent: 10,
      paymentTermsDays: 30,
      status: 'issued',
      paidAmount: 0,
      createdBy: 'owner-1',
      totals: {
        subtotal: 320_000,
        tradeDiscount: 32_000,
        vatableAmount: 216_000,
        vat: 38_880,
        total: 326_880,
      },
    });
    expect(bill?.dueDate).toBe(
      new Date(Date.parse(`${bill?.issueDate as string}T00:00:00Z`) + 30 * 86_400_000)
        .toISOString()
        .slice(0, 10),
    );
    expect((bill?.items as unknown[]).length).toBe(2);
    expect(bill?.items).toContainEqual(
      expect.objectContaining({ productId: 'p1', qty: 30, unitPrice: 8_000, lineDiscount: 0, lineTotal: 240_000 }),
    );

    expect(await distributorBalance(w)).toBe(326_880);
    const ledger = (await company(w).collection('distributorLedger').doc('DB-000001').get()).data();
    expect(ledger).toMatchObject({ kind: 'bill', amount: 326_880, balanceAfter: 326_880, distributorId: 'd1' });

    const order = (await company(w).collection('orders').doc(orderId).get()).data();
    expect(order).toMatchObject({ status: 'billed', billId: 'DB-000001', billTotal: 326_880 });
  });

  it('bills only what was set and numbers bills in sequence', async () => {
    const w = await world();
    const first = await setOrder(w, { p1: 0, p2: 10 });
    await runAdvanceOrder(w.owner, { action: 'bill', orderId: first }, db);
    const bill = await invoice(w, 'DB-000001');
    expect((bill?.items as unknown[]).length).toBe(1);
    expect(bill?.totals).toMatchObject({ subtotal: 80_000, vat: 0, total: 72_000 });

    const second = await setOrder(w, { p1: 1 });
    await runAdvanceOrder(w.manager, { action: 'bill', orderId: second }, db);
    expect(await invoice(w, 'DB-000002')).toMatchObject({ billNo: 'DB-000002' });
  });

  it('is safe to repeat: a second bill action changes nothing', async () => {
    const w = await world();
    const orderId = await setOrder(w);
    await runAdvanceOrder(w.owner, { action: 'bill', orderId }, db);
    const again = await runAdvanceOrder(w.owner, { action: 'bill', orderId }, db);
    expect(again.alreadyDone).toBe(true);
    expect((await company(w).collection('invoices').get()).size).toBe(1);
    expect(await distributorBalance(w)).toBe(326_880);
  });
});

describe('credit control', () => {
  const limited = { creditLimit: 400_000, balance: 100_000 };

  it('stops a bill that takes the balance over the limit, without side effects', async () => {
    const w = await world({ distributor: limited });
    const orderId = await setOrder(w);
    const error = await failure(runAdvanceOrder(w.owner, { action: 'bill', orderId }, db));
    expect(error.code).toBe('failed-precondition');
    expect(detailsOf(error)).toMatchObject({
      code: 'credit_limit_exceeded',
      balance: 100_000,
      creditLimit: 400_000,
      billTotal: 326_880,
      overBy: 26_880,
      mode: 'warn',
      canOverride: true,
    });
    expect((await company(w).collection('invoices').get()).size).toBe(0);
    expect(await distributorBalance(w)).toBe(100_000);
    expect((await company(w).collection('orders').doc(orderId).get()).get('status')).toBe('set');
    expect((await company(w).collection('counters').doc('bill').get()).exists).toBe(false);
  });

  it('lets the owner go ahead with a reason and writes an audit entry', async () => {
    const w = await world({ distributor: limited });
    const orderId = await setOrder(w);
    await runAdvanceOrder(
      w.owner,
      { action: 'bill', orderId, creditOverride: { reason: 'Cheque due Monday' } },
      db,
    );
    expect(await distributorBalance(w)).toBe(426_880);
    expect((await invoice(w, 'DB-000001'))?.creditOverride).toMatchObject({
      reason: 'Cheque due Monday',
      overBy: 26_880,
    });
    const entries = await auditEntries(w, 'bill.creditOverride');
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      who: { uid: 'owner-1', role: 'owner' },
      billNo: 'DB-000001',
      distributorId: 'd1',
      new: { reason: 'Cheque due Monday', overBy: 26_880 },
    });
  });

  it('lets a manager go ahead in warn mode only', async () => {
    const warn = await world({ distributor: limited });
    const warnOrder = await setOrder(warn);
    await runAdvanceOrder(
      warn.manager,
      { action: 'bill', orderId: warnOrder, creditOverride: { reason: 'Owner agreed' } },
      db,
    );
    expect(await invoice(warn, 'DB-000001')).toBeDefined();

    const block = await world({ distributor: limited, creditLimitMode: 'block' });
    const blockOrder = await setOrder(block);
    const asked = await failure(runAdvanceOrder(block.manager, { action: 'bill', orderId: blockOrder }, db));
    expect(detailsOf(asked)).toMatchObject({ code: 'credit_limit_exceeded', canOverride: false });
    const forced = await failure(
      runAdvanceOrder(
        block.manager,
        { action: 'bill', orderId: blockOrder, creditOverride: { reason: 'Please' } },
        db,
      ),
    );
    expect(forced.code).toBe('permission-denied');
    expect(detailsOf(forced)).toMatchObject({ code: 'credit_override_forbidden' });
    expect((await company(block).collection('invoices').get()).size).toBe(0);

    const owner = await failure(runAdvanceOrder(block.owner, { action: 'bill', orderId: blockOrder }, db));
    expect(detailsOf(owner)).toMatchObject({ canOverride: true, mode: 'block' });
    await runAdvanceOrder(
      block.owner,
      { action: 'bill', orderId: blockOrder, creditOverride: { reason: 'Owner decision' } },
      db,
    );
    expect(await auditEntries(block, 'bill.creditOverride')).toHaveLength(1);
  });

  it('does not write an audit entry when the override was not needed', async () => {
    const w = await world({ distributor: { creditLimit: 9_000_000, balance: 0 } });
    const orderId = await setOrder(w);
    await runAdvanceOrder(
      w.owner,
      { action: 'bill', orderId, creditOverride: { reason: 'Just in case' } },
      db,
    );
    expect(await auditEntries(w, 'bill.creditOverride')).toHaveLength(0);
    expect((await invoice(w, 'DB-000001'))?.creditOverride).toBeNull();
  });
});

describe('manual bills', () => {
  it('lets the owner and a manager bill a distributor without an order', async () => {
    const w = await world();
    const fromOwner = await manual(w);
    const fromManager = await manual(w, w.manager, { note: 'Depot sale' });
    expect(fromOwner).toMatchObject({ billNo: 'DB-000001', alreadyDone: false });
    expect(fromManager.billNo).toBe('DB-000002');

    const bill = await invoice(w, 'DB-000001');
    // 10 x 100.00 (VAT) + 5 x 20.00 = 1,100.00 less 10% = 990.00; VAT lines carry 1,000/1,100 of the 110.00.
    expect(bill).toMatchObject({
      type: 'distributor_sale',
      source: 'manual',
      orderId: null,
      totals: { subtotal: 110_000, tradeDiscount: 11_000, vatableAmount: 90_000, vat: 16_200, total: 115_200 },
    });
    expect((await invoice(w, 'DB-000002'))?.note).toBe('Depot sale');
    expect(await distributorBalance(w)).toBe(230_400);
  });

  it('takes names, codes and VAT flags from the products, not the request', async () => {
    const w = await world();
    await runCreateManualBill(
      w.owner,
      {
        distributorId: 'd1',
        clientRef: randomUUID(),
        lines: [{ productId: 'p2', qty: 1, unitPrice: 5_000, lineDiscount: 0, name: 'Hacked', vatApplicable: true }],
      },
      db,
    );
    const bill = await invoice(w, 'DB-000001');
    expect(bill?.items).toEqual([
      expect.objectContaining({ productId: 'p2', name: 'Product p2', code: 'P2', vatApplicable: false }),
    ]);
    expect((bill?.totals as { vat: number }).vat).toBe(0);
  });

  it('takes a line discount off before the trade discount', async () => {
    const w = await world();
    await manual(w, w.owner, { lines: [{ productId: 'p1', qty: 4, unitPrice: 2_500, lineDiscount: 1_000 }] });
    expect((await invoice(w, 'DB-000001'))?.totals).toEqual({
      subtotal: 9_000,
      tradeDiscount: 900,
      vatableAmount: 8_100,
      vat: 1_458,
      total: 9_558,
    });
  });

  it('is repeated safely with the same client reference', async () => {
    const w = await world();
    const clientRef = randomUUID();
    const first = await manual(w, w.owner, { clientRef });
    const second = await manual(w, w.owner, { clientRef });
    expect(second).toMatchObject({ billNo: first.billNo, alreadyDone: true });
    expect((await company(w).collection('invoices').get()).size).toBe(1);
    expect(await distributorBalance(w)).toBe(115_200);
  });

  it('is for the owner and managers only', async () => {
    const w = await world();
    for (const who of [w.store, w.d1]) {
      const error = await failure(manual(w, who));
      expect(error.code).toBe('permission-denied');
    }
    expect((await company(w).collection('invoices').get()).size).toBe(0);
  });

  it('refuses direct mode, an inactive distributor and an unknown product', async () => {
    const direct = await world({ mode: 'direct' });
    expect(detailsOf(await failure(manual(direct)))).toMatchObject({ code: 'direct_mode' });

    const inactive = await world({ distributor: { active: false } });
    expect(detailsOf(await failure(manual(inactive)))).toMatchObject({ code: 'inactive_distributor' });

    const w = await world();
    const error = await failure(
      manual(w, w.owner, { lines: [{ productId: 'nope', qty: 1, unitPrice: 100, lineDiscount: 0 }] }),
    );
    expect(detailsOf(error)).toMatchObject({ code: 'unavailable_product' });
    expect((await company(w).collection('invoices').get()).size).toBe(0);
  });

  it('refuses an invalid request without writing anything', async () => {
    const w = await world();
    for (const lines of [
      [],
      [{ productId: 'p1', qty: 0, unitPrice: 100, lineDiscount: 0 }],
      [{ productId: 'p1', qty: 1, unitPrice: 10.5, lineDiscount: 0 }],
      [
        { productId: 'p1', qty: 1, unitPrice: 100, lineDiscount: 0 },
        { productId: 'p1', qty: 1, unitPrice: 100, lineDiscount: 0 },
      ],
    ]) {
      const error = await failure(manual(w, w.owner, { lines }));
      expect(error.code).toBe('invalid-argument');
    }
    const tooMuch = await failure(
      manual(w, w.owner, { lines: [{ productId: 'p1', qty: 1, unitPrice: 100, lineDiscount: 101 }] }),
    );
    expect(detailsOf(tooMuch)).toMatchObject({ code: 'invalid_bill' });
    expect((await company(w).collection('invoices').get()).size).toBe(0);
  });

  it('applies the credit check too', async () => {
    const w = await world({ distributor: { creditLimit: 100_000, balance: 0 } });
    const error = await failure(manual(w));
    expect(detailsOf(error)).toMatchObject({ code: 'credit_limit_exceeded', overBy: 15_200 });
    await manual(w, w.owner, { creditOverride: { reason: 'Prepaid by transfer' } });
    expect(await auditEntries(w, 'bill.creditOverride')).toHaveLength(1);
  });
});

describe('cancelling a bill', () => {
  it('reverses the balance, records the cancellation and keeps the bill', async () => {
    const w = await world();
    await manual(w);
    expect(await distributorBalance(w)).toBe(115_200);

    const result = await runCancelBill(w.owner, { billId: 'DB-000001', reason: 'Wrong prices' }, db);
    expect(result).toEqual({ billId: 'DB-000001', billNo: 'DB-000001', alreadyDone: false });

    const bill = await invoice(w, 'DB-000001');
    expect(bill).toMatchObject({ status: 'cancelled', cancelReason: 'Wrong prices', cancelledBy: 'owner-1' });
    expect((bill?.history as { type: string }[]).map((entry) => entry.type)).toEqual(['issued', 'cancelled']);
    expect(await distributorBalance(w)).toBe(0);

    const cancellation = (await company(w).collection('billCancellations').doc('DB-000001').get()).data();
    expect(cancellation).toMatchObject({ billNo: 'DB-000001', total: 115_200, reason: 'Wrong prices', distributorId: 'd1' });
    const reversal = (await company(w).collection('distributorLedger').doc('DB-000001_cancel').get()).data();
    expect(reversal).toMatchObject({ kind: 'bill_cancel', amount: -115_200, balanceAfter: 0, reverses: 'DB-000001' });
    // The original ledger entry stays: ledgers are append only.
    expect((await company(w).collection('distributorLedger').doc('DB-000001').get()).exists).toBe(true);
    expect(await auditEntries(w, 'bill.cancel')).toHaveLength(1);
  });

  it('is repeated safely', async () => {
    const w = await world();
    await manual(w);
    await runCancelBill(w.owner, { billId: 'DB-000001', reason: 'Wrong prices' }, db);
    const again = await runCancelBill(w.owner, { billId: 'DB-000001', reason: 'Wrong prices' }, db);
    expect(again.alreadyDone).toBe(true);
    expect(await distributorBalance(w)).toBe(0);
    expect(await auditEntries(w, 'bill.cancel')).toHaveLength(1);
  });

  it('is for the owner only', async () => {
    const w = await world();
    await manual(w);
    for (const who of [w.manager, w.store, w.d1]) {
      const error = await failure(runCancelBill(who, { billId: 'DB-000001', reason: 'No' }, db));
      expect(error.code).toBe('permission-denied');
    }
    expect((await invoice(w, 'DB-000001'))?.status).toBe('issued');
  });

  it('refuses a bill with a payment against it', async () => {
    const w = await world();
    await manual(w);
    await company(w).collection('invoices').doc('DB-000001').update({ status: 'part_paid', paidAmount: 50_000 });
    const error = await failure(runCancelBill(w.owner, { billId: 'DB-000001', reason: 'Oops' }, db));
    expect(detailsOf(error)).toMatchObject({ code: 'has_payments' });
    expect(await distributorBalance(w)).toBe(115_200);
  });

  it('needs a reason and a real bill', async () => {
    const w = await world();
    await manual(w);
    const noReason = await failure(runCancelBill(w.owner, { billId: 'DB-000001', reason: '  ' }, db));
    expect(detailsOf(noReason)).toMatchObject({ code: 'reason_required' });
    const missing = await failure(runCancelBill(w.owner, { billId: 'DB-999999', reason: 'x' }, db));
    expect(missing.code).toBe('not-found');
    await company(w).collection('invoices').doc('inv-sale').set({ type: 'sale', status: 'issued', distributorId: 'd1' });
    const sale = await failure(runCancelBill(w.owner, { billId: 'inv-sale', reason: 'x' }, db));
    expect(detailsOf(sale)).toMatchObject({ code: 'not_a_bill' });
  });
});

describe('resending the notice', () => {
  it('emails the distributor and records the send', async () => {
    const w = await world({ distributor: { email: 'kandy@example.com' } });
    await manual(w);
    const result = await runResendBillNotice(w.manager, { billId: 'DB-000001' }, db);
    expect(result.channels).toEqual(['email']);

    const mail = await db.doc(`mail/bill_${w.companyId}_DB-000001_1`).get();
    expect(mail.get('to')).toEqual(['kandy@example.com']);
    expect(mail.get('message.subject')).toBe('Bill DB-000001 from Ceylon Foods');

    await runResendBillNotice(w.owner, { billId: 'DB-000001' }, db);
    expect((await db.doc(`mail/bill_${w.companyId}_DB-000001_2`).get()).exists).toBe(true);
    const bill = await invoice(w, 'DB-000001');
    expect(bill?.noticeCount).toBe(2);
    expect((bill?.history as { type: string }[]).map((entry) => entry.type)).toEqual([
      'issued',
      'notice_sent',
      'notice_sent',
    ]);
  });

  it('queues an SMS when SMS is on', async () => {
    const w = await world({ smsEnabled: true, distributor: { smsNumber: '+94771234567' } });
    await manual(w);
    const result = await runResendBillNotice(w.owner, { billId: 'DB-000001' }, db);
    expect(result.channels).toEqual(['sms']);
    const sms = (await company(w).collection('smsOutbox').doc('bill_DB-000001_1').get()).data();
    expect(sms).toMatchObject({ to: '+94771234567', status: 'queued', refType: 'bill' });
    expect(sms?.text).toContain('DB-000001');
  });

  it('says so when there is nobody to send to', async () => {
    const w = await world();
    await manual(w);
    const error = await failure(runResendBillNotice(w.owner, { billId: 'DB-000001' }, db));
    expect(detailsOf(error)).toMatchObject({ code: 'no_channel' });
    expect((await invoice(w, 'DB-000001'))?.noticeCount).toBe(0);
  });

  it('refuses a cancelled bill and other roles', async () => {
    const w = await world({ distributor: { email: 'kandy@example.com' } });
    await manual(w);
    expect((await failure(runResendBillNotice(w.d1, { billId: 'DB-000001' }, db))).code).toBe('permission-denied');
    await runCancelBill(w.owner, { billId: 'DB-000001', reason: 'Wrong' }, db);
    const error = await failure(runResendBillNotice(w.owner, { billId: 'DB-000001' }, db));
    expect(detailsOf(error)).toMatchObject({ code: 'cancelled' });
  });
});
