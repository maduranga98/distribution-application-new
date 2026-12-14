import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { adminDb } from '../admin';
import type { Caller } from '../auth/policy';
import { colomboDate } from '../closing/dates';
import { runCloseCashDay, runRecordBankDeposit } from './handlers';
import { applyExpense, applyPaymentCollection, applyPaymentReversal } from './triggers';

const db = adminDb();
const TODAY = colomboDate();

const caller = (companyId: string, role: Caller['role'], distributorId: string | null): Caller => ({
  uid: `${role}-uid`,
  companyId,
  role,
  distributorId,
});

async function world() {
  const companyId = `co-${randomUUID()}`;
  await db.doc(`companies/${companyId}`).set({ name: 'Test Co', settings: { mode: 'principal' } });
  return {
    companyId,
    dist1: caller(companyId, 'distributor', 'd1'),
    owner: caller(companyId, 'owner', null),
  };
}

const book = (companyId: string) => db.collection(`companies/${companyId}/cashbook`);

async function pay(
  companyId: string,
  id: string,
  over: Record<string, unknown> = {},
): Promise<void> {
  await db.doc(`companies/${companyId}/payments/${id}`).set({
    type: 'customer',
    partyId: 'c1',
    distributorId: 'd1',
    amount: 150_000,
    method: 'cash',
    status: 'received',
    createdBy: 'u1',
    createdAt: new Date(),
    ...over,
  });
}

async function expense(companyId: string, id: string, amount: number, over = {}): Promise<void> {
  await db.doc(`companies/${companyId}/expenses/${id}`).set({
    distributorId: 'd1',
    date: TODAY,
    category: 'fuel',
    amount,
    note: 'Fuel',
    createdBy: 'u1',
    ...over,
  });
}

describe('collections', () => {
  it('adds a cash payment once, however often the event repeats', async () => {
    const w = await world();
    await pay(w.companyId, 'p1');
    expect(await applyPaymentCollection(w.companyId, 'p1', db)).toBe('applied');
    expect(await applyPaymentCollection(w.companyId, 'p1', db)).toBe('duplicate');
    const entry = await book(w.companyId).doc('collection_p1').get();
    expect(entry.data()).toMatchObject({
      kind: 'collection',
      amount: 150_000,
      date: TODAY,
      distributorId: 'd1',
    });
    expect((await book(w.companyId).get()).size).toBe(1);
  });

  it('never adds a cheque, a rep’s cash or a distributor payment', async () => {
    const w = await world();
    await pay(w.companyId, 'cheque', { method: 'cheque' });
    await pay(w.companyId, 'rep', { repId: 'rep1' });
    await pay(w.companyId, 'dist', { type: 'distributor' });
    for (const id of ['cheque', 'rep', 'dist']) {
      expect(await applyPaymentCollection(w.companyId, id, db)).toBe('ignored');
    }
    expect((await book(w.companyId).get()).size).toBe(0);
  });

  it('adds nothing for a payment already cancelled', async () => {
    const w = await world();
    await pay(w.companyId, 'late', { status: 'cancelled' });
    expect(await applyPaymentCollection(w.companyId, 'late', db)).toBe('ignored');
  });

  it('reverses a bounced or cancelled cash payment once', async () => {
    const w = await world();
    await pay(w.companyId, 'p1');
    await applyPaymentCollection(w.companyId, 'p1', db);
    expect(await applyPaymentReversal(w.companyId, 'p1', db)).toBe('applied');
    expect(await applyPaymentReversal(w.companyId, 'p1', db)).toBe('duplicate');
    const sum = (await book(w.companyId).get()).docs.reduce(
      (s, d) => s + Number(d.get('amount')),
      0,
    );
    expect(sum).toBe(0);
  });

  it('does not reverse a payment that never entered the book', async () => {
    const w = await world();
    await pay(w.companyId, 'chq', { method: 'cheque' });
    expect(await applyPaymentReversal(w.companyId, 'chq', db)).toBe('ignored');
  });
});

describe('expenses', () => {
  it('takes the cash out once, and a reversing expense puts it back', async () => {
    const w = await world();
    await expense(w.companyId, 'e1', 20_000);
    expect(await applyExpense(w.companyId, 'e1', db)).toBe('applied');
    expect(await applyExpense(w.companyId, 'e1', db)).toBe('duplicate');
    expect((await book(w.companyId).doc('expense_e1').get()).get('amount')).toBe(-20_000);

    await expense(w.companyId, 'e2', -20_000, { reversesId: 'e1', note: 'Entered twice' });
    await applyExpense(w.companyId, 'e2', db);
    expect((await book(w.companyId).doc('expense_e2').get()).get('amount')).toBe(20_000);
  });

  it('ignores a zero expense', async () => {
    const w = await world();
    await expense(w.companyId, 'zero', 0);
    expect(await applyExpense(w.companyId, 'zero', db)).toBe('ignored');
  });
});

describe('recordBankDeposit', () => {
  const deposit = {
    amount: 100_000,
    bank: 'Sampath',
    date: TODAY,
    reference: 'S-1',
    requestId: 'req-0001',
  };

  it('takes cash to the bank once for one request id', async () => {
    const w = await world();
    const first = await runRecordBankDeposit(w.dist1, deposit, db);
    const second = await runRecordBankDeposit(w.dist1, deposit, db);
    expect(first.alreadyDone).toBe(false);
    expect(second.alreadyDone).toBe(true);
    expect((await book(w.companyId).get()).size).toBe(1);
    expect((await book(w.companyId).doc(first.entryId).get()).data()).toMatchObject({
      kind: 'bank_deposit',
      amount: -100_000,
      distributorId: 'd1',
    });
  });

  it('is for a distributor only, never in the future, never zero', async () => {
    const w = await world();
    await expect(runRecordBankDeposit(w.owner, deposit, db)).rejects.toMatchObject({
      code: 'permission-denied',
    });
    await expect(
      runRecordBankDeposit(w.dist1, { ...deposit, date: '2999-01-01', requestId: 'r2' }, db),
    ).rejects.toMatchObject({ code: 'invalid-argument' });
    await expect(
      runRecordBankDeposit(w.dist1, { ...deposit, amount: 0, requestId: 'r3' }, db),
    ).rejects.toMatchObject({ code: 'invalid-argument' });
  });

  it('cannot take over another distributor’s request id', async () => {
    const w = await world();
    await runRecordBankDeposit(w.dist1, deposit, db);
    const other = caller(w.companyId, 'distributor', 'd2');
    await expect(runRecordBankDeposit(other, deposit, db)).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });
});

describe('closeCashDay', () => {
  it('closes cash as opening plus the day, and records a short count', async () => {
    const w = await world();
    await book(w.companyId)
      .doc('opening_x')
      .set({ distributorId: 'd1', date: '2000-01-01', kind: 'opening', amount: 100_000 });
    await pay(w.companyId, 'p1');
    await applyPaymentCollection(w.companyId, 'p1', db);
    await expense(w.companyId, 'e1', 20_000);
    await applyExpense(w.companyId, 'e1', db);
    await runRecordBankDeposit(
      w.dist1,
      { amount: 100_000, bank: 'BOC', date: TODAY, requestId: 'req-0002' },
      db,
    );
    // Another distributor's cash never mixes in.
    await book(w.companyId)
      .doc('collection_other')
      .set({ distributorId: 'd2', date: TODAY, kind: 'collection', amount: 999_999 });

    const out = await runCloseCashDay(w.dist1, { date: TODAY, counted: 129_000 }, db);
    // 1,000.00 + 1,500.00 - 200.00 - 1,000.00 = 1,300.00; counted 1,290.00.
    expect(out).toMatchObject({
      opening: 100_000,
      closing: 130_000,
      counted: 129_000,
      difference: -1_000,
    });
    const stored = await db.doc(`companies/${w.companyId}/dayCashCloses/d1_${TODAY}`).get();
    expect(stored.data()).toMatchObject({ difference: -1_000, distributorId: 'd1' });
  });

  it('is for a distributor only', async () => {
    const w = await world();
    await expect(runCloseCashDay(w.owner, { date: TODAY, counted: 0 }, db)).rejects.toMatchObject({
      code: 'permission-denied',
    });
  });
});
