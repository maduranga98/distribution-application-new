import { describe, expect, it } from 'vitest';
import {
  bankDepositEntry,
  cashDifference,
  closingCash,
  collectionEntry,
  entryId,
  expenseEntry,
  handoverEntry,
  reversalEntry,
  shortageRecoveryEntry,
} from './plan';

const payment = {
  paymentId: 'p1',
  type: 'customer',
  method: 'cash',
  status: 'received',
  distributorId: 'd1',
  repId: '',
  amount: 150_000,
  date: '2026-12-10',
};

describe('collections', () => {
  it('adds a cash payment the office took', () => {
    expect(collectionEntry(payment)).toMatchObject({
      kind: 'collection',
      amount: 150_000,
      refType: 'payment',
      refId: 'p1',
    });
  });

  it('never adds a cheque', () => {
    expect(collectionEntry({ ...payment, method: 'cheque' })).toBeNull();
    expect(collectionEntry({ ...payment, method: 'bank' })).toBeNull();
  });

  it('leaves a rep’s cash for the day closing, so it is never counted twice', () => {
    expect(collectionEntry({ ...payment, repId: 'rep1' })).toBeNull();
  });

  it('ignores a distributor’s payment to the company and payments no longer received', () => {
    expect(collectionEntry({ ...payment, type: 'distributor' })).toBeNull();
    expect(collectionEntry({ ...payment, status: 'cancelled' })).toBeNull();
    expect(collectionEntry({ ...payment, distributorId: '' })).toBeNull();
  });

  it('ignores zero, negative and fractional amounts', () => {
    expect(collectionEntry({ ...payment, amount: 0 })).toBeNull();
    expect(collectionEntry({ ...payment, amount: -5 })).toBeNull();
    expect(collectionEntry({ ...payment, amount: 10.5 })).toBeNull();
  });

  it('reverses a collection with the same amount, negative', () => {
    const entry = collectionEntry(payment);
    if (!entry) throw new Error('expected an entry');
    expect(reversalEntry(entry, '2026-12-11', 'bounced')).toMatchObject({
      kind: 'adjustment',
      amount: -150_000,
      refId: 'p1',
      date: '2026-12-11',
    });
  });
});

describe('expenses', () => {
  const expense = {
    expenseId: 'e1',
    distributorId: 'd1',
    amount: 20_000,
    date: '2026-12-10',
    note: 'Fuel',
  };
  it('takes the amount out', () => {
    expect(expenseEntry(expense)).toMatchObject({ kind: 'expense', amount: -20_000, refId: 'e1' });
  });
  it('puts a reversing expense back in', () => {
    expect(expenseEntry({ ...expense, amount: -20_000 })?.amount).toBe(20_000);
  });
  it('makes nothing for zero or a fraction', () => {
    expect(expenseEntry({ ...expense, amount: 0 })).toBeNull();
    expect(expenseEntry({ ...expense, amount: 1.5 })).toBeNull();
  });
});

describe('handovers, recoveries and deposits', () => {
  it('counts the cash received at the day closing', () => {
    expect(
      handoverEntry({
        closingId: 'v_2026-12-10',
        distributorId: 'd1',
        receivedCash: 140_000,
        date: '2026-12-10',
      }),
    ).toMatchObject({ kind: 'handover_in', amount: 140_000, refType: 'closing' });
    expect(
      handoverEntry({ closingId: 'x', distributorId: 'd1', receivedCash: 0, date: '2026-12-10' }),
    ).toBeNull();
  });

  it('adds a recovered shortage', () => {
    expect(
      shortageRecoveryEntry({
        shortageId: 's1',
        distributorId: 'd1',
        amount: 10_000,
        date: '2026-12-10',
        note: 'paid',
      }),
    ).toMatchObject({ kind: 'shortage_recovery', amount: 10_000 });
  });

  it('takes a bank deposit out and notes the bank and reference', () => {
    expect(
      bankDepositEntry({
        depositId: 'b1',
        distributorId: 'd1',
        amount: 100_000,
        date: '2026-12-10',
        bank: 'Sampath',
        reference: 'S-77',
      }),
    ).toMatchObject({ kind: 'bank_deposit', amount: -100_000, note: 'Sampath · S-77' });
    expect(
      bankDepositEntry({
        depositId: 'b1',
        distributorId: 'd1',
        amount: -5,
        date: '2026-12-10',
        bank: 'x',
        reference: '',
      }),
    ).toBeNull();
  });
});

describe('ids and figures', () => {
  it('builds the id from the kind and the source, so a retry writes once', () => {
    expect(entryId('expense', 'e1')).toBe('expense_e1');
    expect(entryId('handover_in', 'v_2026-12-10')).toBe('handover_in_v_2026-12-10');
  });

  it('closing cash is opening plus collections and handovers minus expenses and deposits', () => {
    // opening 1,000.00 + collection 1,500.00 + handover 1,400.00 - expense 200.00 - deposit 2,000.00
    expect(closingCash(100_000, [150_000, 140_000, -20_000, -200_000])).toBe(170_000);
  });

  it('shows a short count as negative', () => {
    expect(cashDifference(170_000, 169_000)).toBe(-1_000);
    expect(cashDifference(170_000, 171_000)).toBe(1_000);
  });
});
