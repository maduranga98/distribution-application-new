import { randomUUID } from 'node:crypto';
import { HttpsError } from 'firebase-functions/v2/https';
import { describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { runCancelBill } from '../billing/cancel';
import { runCreateManualBill } from '../billing/manual';
import { applyAdjustment, applyInvoice, applyPayment, reversePayment } from './apply';
import { checkCompanyDrift } from './drift';
import { markerId } from './model';
import { rebuildPartyBalance, runRecalcPartyBalance } from './recalc';
import { runSetPaymentStatus } from './status';

/**
 * Runs against the Firestore emulator. The functions emulator may run the real
 * triggers on the same documents at the same moment; every assertion is about
 * the state afterwards, which the markers make the same whichever runs first.
 */

const db = adminDb();

type World = { companyId: string; owner: Caller; manager: Caller; d1: Caller; d2: Caller };

function caller(
  companyId: string,
  role: Caller['role'],
  uid: string,
  distributorId: string | null,
): Caller {
  return { uid, companyId, role, distributorId };
}

/** A company with distributors d1 and d2, customers c1 and c2 of d1 (14 day credit) and c9 of d2. */
async function world(): Promise<World> {
  const companyId = `co-${randomUUID()}`;
  const company = db.doc(`companies/${companyId}`);
  await company.set({
    name: 'Ceylon Foods',
    settings: { mode: 'principal', billPrefix: 'DB', vatRate: 18, defaultPaymentTermsDays: 14 },
  });
  for (const id of ['d1', 'd2']) {
    await company.collection('distributors').doc(id).set({
      name: `Distributor ${id}`,
      active: true,
      balance: 0,
      creditLimit: 0,
      tradeDiscountPercent: 0,
      paymentTermsDays: 30,
    });
  }
  for (const [id, distributorId] of [
    ['c1', 'd1'],
    ['c2', 'd1'],
    ['c9', 'd2'],
  ] as const) {
    await company
      .collection('customers')
      .doc(id)
      .set({ name: `Shop ${id}`, distributorId, active: true, balance: 0, creditDays: 14 });
  }
  await company.collection('users').doc('owner-1').set({ role: 'owner', active: true });
  await company.collection('products').doc('p1').set({
    code: 'P1',
    name: 'Product p1',
    packSize: 12,
    baseUnit: 'pcs',
    companyPrice: 10_000,
    vatApplicable: false,
    active: true,
  });
  return {
    companyId,
    owner: caller(companyId, 'owner', 'owner-1', null),
    manager: caller(companyId, 'manager', 'manager-1', null),
    d1: caller(companyId, 'distributor', 'dist-user-1', 'd1'),
    d2: caller(companyId, 'distributor', 'dist-user-2', 'd2'),
  };
}

const company = (w: World) => db.doc(`companies/${w.companyId}`);
const read = async (w: World, path: string) =>
  (await db.doc(`companies/${w.companyId}/${path}`).get()).data() ?? {};
const balanceOf = async (w: World, collection: 'customers' | 'distributors', id: string) =>
  (await read(w, `${collection}/${id}`)).balance as number;

async function putSale(w: World, id: string, total: number, patch: Record<string, unknown> = {}) {
  await company(w).collection('invoices').doc(id).set({
    type: 'sale',
    number: id,
    customerId: 'c1',
    distributorId: 'd1',
    total,
    date: '2026-12-01',
    createdBy: 'rep1',
    createdAt: new Date(),
    ...patch,
  });
}

async function putPayment(
  w: World,
  id: string,
  amount: number,
  allocations: { invoiceId: string; amount: number }[] = [],
  patch: Record<string, unknown> = {},
) {
  await company(w).collection('payments').doc(id).set({
    type: 'customer',
    partyId: 'c1',
    distributorId: 'd1',
    amount,
    method: 'cash',
    reference: '',
    chequeNo: '',
    chequeDate: '',
    bank: '',
    allocations,
    receivedBy: 'rep1',
    createdBy: 'rep1',
    repId: 'rep1',
    status: 'received',
    createdAt: new Date(),
    ...patch,
  });
}

const settle = async (w: World, ...jobs: (() => Promise<unknown>)[]) => {
  for (const job of jobs) await job();
  return w;
};

async function failure(promise: Promise<unknown>): Promise<HttpsError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HttpsError) return error;
    throw error;
  }
  throw new Error('expected the call to fail');
}

describe('a sale invoice', () => {
  it('raises the balance, starts fully due and gets a due date from the customer’s credit days', async () => {
    const w = await world();
    await putSale(w, 'inv-1', 80_000);
    await applyInvoice(w.companyId, 'inv-1', db);

    expect(await balanceOf(w, 'customers', 'c1')).toBe(80_000);
    expect(await read(w, 'invoices/inv-1')).toMatchObject({
      paidAmount: 0,
      balanceDue: 80_000,
      paymentStatus: 'unpaid',
      issueDate: '2026-12-01',
      dueDate: '2026-12-15',
    });
    expect((await read(w, 'customers/c1')).lastBillAt).toBeDefined();
  });

  it('is counted once when its event is retried or delivered twice at the same time', async () => {
    const w = await world();
    await putSale(w, 'inv-1', 50_000);
    await Promise.all([
      applyInvoice(w.companyId, 'inv-1', db),
      applyInvoice(w.companyId, 'inv-1', db),
      applyInvoice(w.companyId, 'inv-1', db),
    ]);
    await applyInvoice(w.companyId, 'inv-1', db);
    expect(await balanceOf(w, 'customers', 'c1')).toBe(50_000);
  });

  it('lowers the balance for a return and leaves no balance due', async () => {
    const w = await world();
    await putSale(w, 'inv-1', 50_000);
    await putSale(w, 'ret-1', 12_000, { type: 'return' });
    await settle(
      w,
      () => applyInvoice(w.companyId, 'inv-1', db),
      () => applyInvoice(w.companyId, 'ret-1', db),
    );
    expect(await balanceOf(w, 'customers', 'c1')).toBe(38_000);
    expect(await read(w, 'invoices/ret-1')).toMatchObject({ paidAmount: 0, balanceDue: 0 });
  });

  it('rejects an invoice for a customer that belongs to another distributor, without a balance change', async () => {
    const w = await world();
    await putSale(w, 'inv-x', 10_000, { customerId: 'c9', distributorId: 'd1' });
    await applyInvoice(w.companyId, 'inv-x', db);
    expect(await balanceOf(w, 'customers', 'c9')).toBe(0);
    expect(await read(w, `financeProcessed/${markerId('invoice', 'inv-x')}`)).toMatchObject({
      status: 'rejected',
      reason: 'distributor_mismatch',
    });
  });
});

describe('bill then payment', () => {
  it('lowers the balance and the invoice’s due amount', async () => {
    const w = await world();
    await putSale(w, 'inv-1', 80_000);
    await applyInvoice(w.companyId, 'inv-1', db);
    await putPayment(w, 'pay-1', 30_000, [{ invoiceId: 'inv-1', amount: 30_000 }]);
    await applyPayment(w.companyId, 'pay-1', db);

    expect(await balanceOf(w, 'customers', 'c1')).toBe(50_000);
    expect(await read(w, 'invoices/inv-1')).toMatchObject({
      paidAmount: 30_000,
      balanceDue: 50_000,
      paymentStatus: 'partial',
    });
    expect(await read(w, 'paymentAllocations/pay-1_inv-1')).toMatchObject({
      paymentId: 'pay-1',
      billId: 'inv-1',
      amount: 30_000,
      status: 'applied',
    });
    expect((await read(w, 'payments/pay-1')).receiptNo).toMatch(/^RC-\d{6}$/);
  });

  it('is counted once when the event is delivered twice', async () => {
    const w = await world();
    await putSale(w, 'inv-1', 80_000);
    await applyInvoice(w.companyId, 'inv-1', db);
    await putPayment(w, 'pay-1', 30_000, [{ invoiceId: 'inv-1', amount: 30_000 }]);
    await Promise.all([
      applyPayment(w.companyId, 'pay-1', db),
      applyPayment(w.companyId, 'pay-1', db),
    ]);
    await applyPayment(w.companyId, 'pay-1', db);

    expect(await balanceOf(w, 'customers', 'c1')).toBe(50_000);
    expect((await read(w, 'invoices/inv-1')).paidAmount).toBe(30_000);
  });

  it('numbers receipts one after another', async () => {
    const w = await world();
    for (const id of ['pay-1', 'pay-2', 'pay-3']) await putPayment(w, id, 1_000);
    await Promise.all(['pay-1', 'pay-2', 'pay-3'].map((id) => applyPayment(w.companyId, id, db)));
    const numbers = await Promise.all(
      ['pay-1', 'pay-2', 'pay-3'].map(async (id) => (await read(w, `payments/${id}`)).receiptNo),
    );
    expect(new Set(numbers).size).toBe(3);
  });
});

describe('payment then bill', () => {
  it('keeps the allocation pending, then applies it when the invoice arrives', async () => {
    const w = await world();
    await putPayment(w, 'pay-1', 30_000, [{ invoiceId: 'inv-late', amount: 30_000 }]);
    await applyPayment(w.companyId, 'pay-1', db);

    expect(await balanceOf(w, 'customers', 'c1')).toBe(-30_000);
    expect(await read(w, 'paymentAllocations/pay-1_inv-late')).toMatchObject({
      status: 'pending',
      amount: 30_000,
    });

    await putSale(w, 'inv-late', 80_000);
    await applyInvoice(w.companyId, 'inv-late', db);

    expect(await balanceOf(w, 'customers', 'c1')).toBe(50_000);
    expect(await read(w, 'invoices/inv-late')).toMatchObject({
      paidAmount: 30_000,
      balanceDue: 50_000,
      paymentStatus: 'partial',
    });
    expect(await read(w, 'paymentAllocations/pay-1_inv-late')).toMatchObject({
      status: 'applied',
      amount: 30_000,
    });
  });

  it('applies only up to the invoice total and leaves the rest on account', async () => {
    const w = await world();
    await putPayment(w, 'pay-1', 100_000, [{ invoiceId: 'inv-late', amount: 100_000 }]);
    await applyPayment(w.companyId, 'pay-1', db);
    await putSale(w, 'inv-late', 80_000);
    await applyInvoice(w.companyId, 'inv-late', db);

    expect(await read(w, 'invoices/inv-late')).toMatchObject({
      paidAmount: 80_000,
      balanceDue: 0,
      paymentStatus: 'paid',
    });
    expect(await balanceOf(w, 'customers', 'c1')).toBe(-20_000);
  });

  it('ignores a waiting allocation that names an invoice of another customer', async () => {
    const w = await world();
    await putPayment(w, 'pay-1', 30_000, [{ invoiceId: 'inv-other', amount: 30_000 }]);
    await applyPayment(w.companyId, 'pay-1', db);
    await putSale(w, 'inv-other', 80_000, { customerId: 'c2' });
    await applyInvoice(w.companyId, 'inv-other', db);

    expect(await read(w, 'invoices/inv-other')).toMatchObject({ paidAmount: 0, balanceDue: 80_000 });
    expect(await read(w, 'paymentAllocations/pay-1_inv-other')).toMatchObject({ status: 'void' });
    expect(await balanceOf(w, 'customers', 'c1')).toBe(-30_000);
    expect(await balanceOf(w, 'customers', 'c2')).toBe(80_000);
  });
});

describe('partial allocations', () => {
  it('shares a payment over several invoices, oldest first as asked, and keeps the rest on account', async () => {
    const w = await world();
    await putSale(w, 'inv-a', 40_000);
    await putSale(w, 'inv-b', 60_000);
    await settle(
      w,
      () => applyInvoice(w.companyId, 'inv-a', db),
      () => applyInvoice(w.companyId, 'inv-b', db),
    );
    await putPayment(w, 'pay-1', 70_000, [
      { invoiceId: 'inv-a', amount: 40_000 },
      { invoiceId: 'inv-b', amount: 20_000 },
    ]);
    await applyPayment(w.companyId, 'pay-1', db);

    expect(await read(w, 'invoices/inv-a')).toMatchObject({ paidAmount: 40_000, balanceDue: 0, paymentStatus: 'paid' });
    expect(await read(w, 'invoices/inv-b')).toMatchObject({ paidAmount: 20_000, balanceDue: 40_000, paymentStatus: 'partial' });
    // 100,000 billed less 70,000 paid; 10,000 of the payment is on account.
    expect(await balanceOf(w, 'customers', 'c1')).toBe(30_000);

    await putPayment(w, 'pay-2', 40_000, [{ invoiceId: 'inv-b', amount: 40_000 }]);
    await applyPayment(w.companyId, 'pay-2', db);
    expect(await read(w, 'invoices/inv-b')).toMatchObject({ paidAmount: 60_000, balanceDue: 0, paymentStatus: 'paid' });
    expect(await balanceOf(w, 'customers', 'c1')).toBe(-10_000);
  });

  it('never allocates more than the payment or more than an invoice owes', async () => {
    const w = await world();
    await putSale(w, 'inv-a', 40_000);
    await applyInvoice(w.companyId, 'inv-a', db);
    await putPayment(w, 'pay-1', 25_000, [
      { invoiceId: 'inv-a', amount: 90_000 },
      { invoiceId: 'inv-a', amount: 1 },
    ]);
    await applyPayment(w.companyId, 'pay-1', db);
    expect((await read(w, 'invoices/inv-a')).paidAmount).toBe(25_000);
  });
});

describe('bounced and cancelled payments', () => {
  async function paidCheque(w: World): Promise<void> {
    await putSale(w, 'inv-1', 80_000);
    await applyInvoice(w.companyId, 'inv-1', db);
    await putPayment(w, 'chq-1', 50_000, [{ invoiceId: 'inv-1', amount: 50_000 }], {
      method: 'cheque',
      chequeNo: '000123',
      chequeDate: '2026-12-10',
      bank: 'Sampath',
    });
    await applyPayment(w.companyId, 'chq-1', db);
  }

  it('reverses a bounced cheque exactly once, however often the function runs', async () => {
    const w = await world();
    await paidCheque(w);
    expect(await balanceOf(w, 'customers', 'c1')).toBe(30_000);

    const changed = await runSetPaymentStatus(
      w.manager,
      { paymentId: 'chq-1', status: 'bounced', reason: 'Refer to drawer' },
      db,
    );
    expect(changed).toMatchObject({ status: 'bounced', alreadyDone: false });

    const outcomes = await Promise.all([
      reversePayment(w.companyId, 'chq-1', db),
      reversePayment(w.companyId, 'chq-1', db),
      reversePayment(w.companyId, 'chq-1', db),
    ]);
    outcomes.push(await reversePayment(w.companyId, 'chq-1', db));

    expect(outcomes.filter((outcome) => outcome.status === 'reversed').length).toBeLessThanOrEqual(1);
    expect(await balanceOf(w, 'customers', 'c1')).toBe(80_000);
    expect(await read(w, 'invoices/inv-1')).toMatchObject({
      paidAmount: 0,
      balanceDue: 80_000,
      paymentStatus: 'unpaid',
    });
    expect(await read(w, 'paymentAllocations/chq-1_inv-1')).toMatchObject({ status: 'reversed' });
    expect(await read(w, `financeProcessed/${markerId('payment', 'chq-1')}`)).toMatchObject({
      reversed: true,
      reversalEffect: 50_000,
    });
  });

  it('records who, why and when in the audit log, and refuses a second change after the first', async () => {
    const w = await world();
    await paidCheque(w);
    await runSetPaymentStatus(w.owner, { paymentId: 'chq-1', status: 'bounced', reason: 'No funds' }, db);

    const entries = await company(w).collection('auditLog').where('what', '==', 'payment.bounced').get();
    expect(entries.size).toBe(1);
    expect(entries.docs[0]?.data()).toMatchObject({
      who: { uid: 'owner-1', role: 'owner' },
      new: { status: 'bounced', reason: 'No funds' },
    });

    const again = await runSetPaymentStatus(w.owner, { paymentId: 'chq-1', status: 'bounced', reason: 'No funds' }, db);
    expect(again.alreadyDone).toBe(true);
    expect((await failure(runSetPaymentStatus(w.owner, { paymentId: 'chq-1', status: 'banked' }, db))).details).toMatchObject({
      code: 'invalid_transition',
    });
    expect(await company(w).collection('auditLog').where('what', '==', 'payment.bounced').get().then((s) => s.size)).toBe(1);
  });

  it('does nothing for a payment that was bounced before its create event ran', async () => {
    const w = await world();
    await putPayment(w, 'chq-1', 50_000, [], { method: 'cheque', status: 'bounced' });
    expect(await reversePayment(w.companyId, 'chq-1', db)).toMatchObject({ status: 'not_applied' });
    await applyPayment(w.companyId, 'chq-1', db);
    expect(await balanceOf(w, 'customers', 'c1')).toBe(0);
    expect(await reversePayment(w.companyId, 'chq-1', db)).toMatchObject({ status: 'not_applied' });
  });

  it('takes a cancelled payment back the same way, and waits-allocations stop waiting', async () => {
    const w = await world();
    await putPayment(w, 'pay-1', 30_000, [{ invoiceId: 'inv-late', amount: 30_000 }]);
    await applyPayment(w.companyId, 'pay-1', db);
    await runSetPaymentStatus(w.owner, { paymentId: 'pay-1', status: 'cancelled', reason: 'Entered twice' }, db);
    await reversePayment(w.companyId, 'pay-1', db);
    expect(await balanceOf(w, 'customers', 'c1')).toBe(0);

    await putSale(w, 'inv-late', 80_000);
    await applyInvoice(w.companyId, 'inv-late', db);
    expect(await read(w, 'invoices/inv-late')).toMatchObject({ paidAmount: 0, balanceDue: 80_000 });
    expect(await balanceOf(w, 'customers', 'c1')).toBe(80_000);
  });

  it('lets a distributor change only its own shops’ payments', async () => {
    const w = await world();
    await putPayment(w, 'pay-1', 1_000);
    await applyPayment(w.companyId, 'pay-1', db);
    const denied = await failure(
      runSetPaymentStatus(w.d2, { paymentId: 'pay-1', status: 'banked' }, db),
    );
    expect(denied.code).toBe('permission-denied');
    const ok = await runSetPaymentStatus(w.d1, { paymentId: 'pay-1', status: 'banked' }, db);
    expect(ok.status).toBe('banked');
    expect((await read(w, 'payments/pay-1')).bankedAt).toBeDefined();
  });

  it('needs a reason to bounce or cancel and refuses other roles', async () => {
    const w = await world();
    await putPayment(w, 'pay-1', 1_000);
    expect((await failure(runSetPaymentStatus(w.owner, { paymentId: 'pay-1', status: 'bounced' }, db))).details)
      .toMatchObject({ code: 'reason_required' });
    const store = caller(w.companyId, 'store', 'store-1', null);
    expect((await failure(runSetPaymentStatus(store, { paymentId: 'pay-1', status: 'banked' }, db))).code)
      .toBe('permission-denied');
  });
});

describe('balance adjustments', () => {
  const opening = (amount: number, patch: Record<string, unknown> = {}) => ({
    type: 'opening',
    customerId: 'c1',
    distributorId: 'd1',
    amount,
    date: '2026-01-01',
    note: 'Opening balance',
    createdBy: 'owner-1',
    createdAt: new Date(),
    ...patch,
  });

  it('applies an opening balance once and audits it', async () => {
    const w = await world();
    await company(w).collection('balanceAdjustments').doc('adj-1').set(opening(25_000));
    await Promise.all([
      applyAdjustment(w.companyId, 'adj-1', db),
      applyAdjustment(w.companyId, 'adj-1', db),
    ]);
    await applyAdjustment(w.companyId, 'adj-1', db);

    expect(await balanceOf(w, 'customers', 'c1')).toBe(25_000);
    const audit = await read(w, 'auditLog/adj_adj-1');
    expect(audit).toMatchObject({
      what: 'balance.adjust',
      who: { uid: 'owner-1', role: 'owner' },
      old: { balance: 0 },
      new: { balance: 25_000, type: 'opening' },
    });
  });

  it('applies a manual distributor adjustment, positive or negative', async () => {
    const w = await world();
    const manual = (id: string, type: string, amount: number) =>
      company(w).collection('balanceAdjustments').doc(id).set({
        type,
        partyType: 'distributor',
        partyId: 'd1',
        distributorId: 'd1',
        amount,
        date: '2026-12-01',
        reason: 'Agreed with finance',
        createdBy: 'owner-1',
        createdAt: new Date(),
      });
    await manual('adj-1', 'correction', 90_000);
    await manual('adj-2', 'write_off', -15_000);
    await applyAdjustment(w.companyId, 'adj-1', db);
    await applyAdjustment(w.companyId, 'adj-2', db);
    expect(await balanceOf(w, 'distributors', 'd1')).toBe(75_000);
  });

  it('rejects an adjustment whose distributor is not the customer’s own', async () => {
    const w = await world();
    await company(w).collection('balanceAdjustments').doc('adj-1').set(opening(25_000, { customerId: 'c9' }));
    await applyAdjustment(w.companyId, 'adj-1', db);
    expect(await balanceOf(w, 'customers', 'c9')).toBe(0);
    expect(await read(w, `financeProcessed/${markerId('adjustment', 'adj-1')}`)).toMatchObject({
      status: 'rejected',
      reason: 'distributor_mismatch',
    });
  });
});

describe('distributor bills and payments', () => {
  const lines = [{ productId: 'p1', qty: 10, unitPrice: 10_000, lineDiscount: 0 }];

  async function issueBill(w: World): Promise<{ billId: string; total: number }> {
    const bill = await runCreateManualBill(
      w.owner,
      { distributorId: 'd1', clientRef: randomUUID(), note: '', lines },
      db,
    );
    return { billId: bill.billId, total: bill.total };
  }

  it('puts an issued bill on the balance once, with a marker so the trigger skips it', async () => {
    const w = await world();
    const { billId, total } = await issueBill(w);
    await applyInvoice(w.companyId, billId, db);
    await applyInvoice(w.companyId, billId, db);

    expect(await balanceOf(w, 'distributors', 'd1')).toBe(total);
    expect(await read(w, `invoices/${billId}`)).toMatchObject({
      balanceDue: total,
      paidAmount: 0,
      status: 'issued',
    });
    expect(await read(w, `financeProcessed/${markerId('invoice', billId)}`)).toMatchObject({
      status: 'applied',
      subtype: 'bill',
      effect: total,
    });
  });

  it('moves a bill through part paid and paid, and back when the cheque bounces', async () => {
    const w = await world();
    const { billId, total } = await issueBill(w);
    const half = Math.floor(total / 2);

    await company(w).collection('payments').doc('dp-1').set({
      type: 'distributor',
      partyId: 'd1',
      distributorId: 'd1',
      amount: half,
      method: 'cheque',
      reference: '',
      chequeNo: '778899',
      chequeDate: '2026-12-20',
      bank: 'HNB',
      allocations: [{ invoiceId: billId, amount: half }],
      receivedBy: 'manager-1',
      createdBy: 'manager-1',
      status: 'received',
      createdAt: new Date(),
    });
    await applyPayment(w.companyId, 'dp-1', db);
    expect(await read(w, `invoices/${billId}`)).toMatchObject({
      paidAmount: half,
      balanceDue: total - half,
      status: 'part_paid',
    });
    expect(await balanceOf(w, 'distributors', 'd1')).toBe(total - half);

    // A bill with money against it cannot be cancelled.
    expect((await failure(runCancelBill(w.owner, { billId, reason: 'Wrong bill' }, db))).details)
      .toMatchObject({ code: 'has_payments' });

    await runSetPaymentStatus(w.owner, { paymentId: 'dp-1', status: 'bounced', reason: 'Returned' }, db);
    await reversePayment(w.companyId, 'dp-1', db);
    expect(await balanceOf(w, 'distributors', 'd1')).toBe(total);
    expect(await read(w, `invoices/${billId}`)).toMatchObject({ paidAmount: 0, status: 'issued' });

    // With the payment taken back, the bill can be cancelled again.
    await runCancelBill(w.owner, { billId, reason: 'Wrong bill' }, db);
    expect(await balanceOf(w, 'distributors', 'd1')).toBe(0);
    expect(await read(w, `invoices/${billId}`)).toMatchObject({ status: 'cancelled', balanceDue: 0 });
  });
});

describe('recalculation', () => {
  /** A busy customer: sales, a return, payments, a bounced cheque and an opening balance. */
  async function busyCustomer(w: World): Promise<number> {
    await company(w).collection('balanceAdjustments').doc('adj-1').set({
      type: 'opening',
      customerId: 'c1',
      distributorId: 'd1',
      amount: 15_000,
      date: '2026-01-01',
      note: 'Opening',
      createdBy: 'owner-1',
      createdAt: new Date(),
    });
    await putSale(w, 'inv-1', 80_000);
    await putSale(w, 'inv-2', 30_000);
    await putSale(w, 'ret-1', 10_000, { type: 'return' });
    await applyAdjustment(w.companyId, 'adj-1', db);
    for (const id of ['inv-1', 'inv-2', 'ret-1']) await applyInvoice(w.companyId, id, db);
    await putPayment(w, 'pay-1', 40_000, [{ invoiceId: 'inv-1', amount: 40_000 }]);
    await putPayment(w, 'chq-1', 25_000, [{ invoiceId: 'inv-2', amount: 25_000 }], { method: 'cheque' });
    await putPayment(w, 'chq-2', 9_000, [], { method: 'cheque' });
    for (const id of ['pay-1', 'chq-1', 'chq-2']) await applyPayment(w.companyId, id, db);
    await runSetPaymentStatus(w.owner, { paymentId: 'chq-1', status: 'bounced', reason: 'Returned' }, db);
    await reversePayment(w.companyId, 'chq-1', db);
    return balanceOf(w, 'customers', 'c1');
  }

  it('rebuilds the same balance the functions derived step by step', async () => {
    const w = await world();
    const incremental = await busyCustomer(w);
    // 15,000 opening + 80,000 + 30,000 - 10,000 - 40,000 - 9,000 (the bounced 25,000 is back)
    expect(incremental).toBe(66_000);

    const result = await rebuildPartyBalance(w.companyId, 'customer', 'c1', null, db);
    expect(result).toMatchObject({
      before: incremental,
      after: incremental,
      corrected: false,
      unprocessed: 0,
      mismatches: 0,
    });
    expect(await balanceOf(w, 'customers', 'c1')).toBe(incremental);
  });

  it('repairs a balance that was damaged, and audits the correction', async () => {
    const w = await world();
    const incremental = await busyCustomer(w);
    await company(w).collection('customers').doc('c1').update({ balance: 999 });

    const result = await runRecalcPartyBalance(
      w.owner,
      { partyType: 'customer', partyId: 'c1' },
      db,
    );
    expect(result).toMatchObject({ before: 999, after: incremental, corrected: true });
    expect(await balanceOf(w, 'customers', 'c1')).toBe(incremental);
    const audit = await company(w).collection('auditLog').where('what', '==', 'balance.recalc').get();
    expect(audit.size).toBe(1);
    expect(audit.docs[0]?.data()).toMatchObject({ old: { balance: 999 }, new: { balance: incremental } });
  });

  it('applies documents whose trigger never ran before it adds up', async () => {
    const w = await world();
    await putSale(w, 'inv-1', 80_000);
    await putPayment(w, 'pay-1', 30_000, [{ invoiceId: 'inv-1', amount: 30_000 }]);
    const result = await rebuildPartyBalance(w.companyId, 'customer', 'c1', null, db);
    expect(result.after).toBe(50_000);
    expect(await balanceOf(w, 'customers', 'c1')).toBe(50_000);
    expect(await read(w, 'invoices/inv-1')).toMatchObject({ paidAmount: 30_000, balanceDue: 50_000 });
  });

  it('rebuilds a distributor from its bills, payments and adjustments', async () => {
    const w = await world();
    const bill = await runCreateManualBill(
      w.owner,
      { distributorId: 'd1', clientRef: randomUUID(), note: '', lines: [{ productId: 'p1', qty: 10, unitPrice: 10_000, lineDiscount: 0 }] },
      db,
    );
    await company(w).collection('payments').doc('dp-1').set({
      type: 'distributor',
      partyId: 'd1',
      distributorId: 'd1',
      amount: 20_000,
      method: 'bank_transfer',
      reference: 'TT-1',
      allocations: [{ invoiceId: bill.billId, amount: 20_000 }],
      receivedBy: 'manager-1',
      createdBy: 'manager-1',
      status: 'received',
      createdAt: new Date(),
    });
    await applyPayment(w.companyId, 'dp-1', db);
    await company(w).collection('balanceAdjustments').doc('adj-1').set({
      type: 'correction',
      partyType: 'distributor',
      partyId: 'd1',
      distributorId: 'd1',
      amount: 5_000,
      date: '2026-12-01',
      reason: 'Freight',
      createdBy: 'owner-1',
      createdAt: new Date(),
    });
    await applyAdjustment(w.companyId, 'adj-1', db);
    const incremental = await balanceOf(w, 'distributors', 'd1');
    expect(incremental).toBe(bill.total - 20_000 + 5_000);

    await company(w).collection('distributors').doc('d1').update({ balance: 1 });
    const result = await rebuildPartyBalance(w.companyId, 'distributor', 'd1', null, db);
    expect(result).toMatchObject({ after: incremental, corrected: true });
  });

  it('is for the owner only', async () => {
    const w = await world();
    expect((await failure(runRecalcPartyBalance(w.manager, { partyType: 'customer', partyId: 'c1' }, db))).code)
      .toBe('permission-denied');
    expect((await failure(runRecalcPartyBalance(w.owner, { partyType: 'customer', partyId: 'nobody' }, db))).code)
      .toBe('not-found');
  });
});

describe('the nightly check', () => {
  it('reports a drifted balance in a company notification and changes nothing', async () => {
    const w = await world();
    await putSale(w, 'inv-1', 80_000);
    await putPayment(w, 'pay-1', 30_000, [{ invoiceId: 'inv-1', amount: 30_000 }]);
    await applyInvoice(w.companyId, 'inv-1', db);
    await applyPayment(w.companyId, 'pay-1', db);

    const clean = await checkCompanyDrift(w.companyId, db, '2026-12-12');
    expect(clean).toMatchObject({ drifted: [], notified: false });

    await company(w).collection('customers').doc('c1').update({ balance: 12_345 });
    const report = await checkCompanyDrift(w.companyId, db, '2026-12-12');
    expect(report.notified).toBe(true);
    expect(report.drifted).toEqual([
      { partyType: 'customer', partyId: 'c1', stored: 12_345, expected: 50_000 },
    ]);
    expect(await balanceOf(w, 'customers', 'c1')).toBe(12_345);

    const note = await read(w, 'notifications/drift_2026-12-12');
    expect(note).toMatchObject({
      kind: 'finance',
      type: 'balance_drift',
      audience: 'company',
      count: 1,
    });
  });
});
