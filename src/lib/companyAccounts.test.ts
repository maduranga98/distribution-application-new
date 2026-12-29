import { describe, expect, it } from 'vitest';
import {
  accountBalances,
  expenseRows,
  parseCompanyAccount,
  parseCompanyEntry,
  type Receipt,
} from './companyAccounts';

const account = (id: string, type: string, openingBalance = 0) =>
  parseCompanyAccount(id, { name: id, type, openingBalance, openingDate: '2026-12-01' });

const entry = (id: string, data: Record<string, unknown>) =>
  parseCompanyEntry(id, { kind: 'expense', date: '2026-12-05', amount: 100, ...data });

const receipt = (extra: Partial<Receipt>): Receipt => ({
  distributorId: 'd1',
  amount: 1_000,
  method: 'cash',
  status: 'received',
  date: '2026-12-05',
  bankedDate: '',
  ...extra,
});

describe('account balances', () => {
  const accounts = [account('till', 'cash', 500), account('boc', 'bank', 10_000)];

  it('moves money for expenses, payments, income, transfers and owner money', () => {
    const balances = accountBalances(
      accounts,
      [
        entry('a', { accountId: 'boc', amount: 2_000 }),
        entry('b', { kind: 'payment', accountId: 'boc', amount: 300 }),
        entry('c', { kind: 'income', accountId: 'till', amount: 50 }),
        entry('d', { kind: 'transfer', accountId: 'boc', toAccountId: 'till', amount: 1_000 }),
        entry('e', { kind: 'owner_out', accountId: 'till', amount: 200 }),
        entry('f', { accountId: '', amount: 9_999 }),
        entry('g', { accountId: 'boc', amount: 5, date: '2026-11-30' }),
      ],
      [],
    );
    expect(balances.map((row) => [row.id, row.balance])).toEqual([
      ['boc', 6_700],
      ['till', 1_350],
    ]);
  });

  it('puts distributor cash in the cash account, and cheques in the bank only once banked', () => {
    const balances = accountBalances(
      accounts,
      [],
      [
        receipt({}),
        receipt({ method: 'bank_transfer', amount: 200 }),
        receipt({ method: 'cheque', amount: 30 }),
        receipt({ method: 'cheque', status: 'banked', bankedDate: '2026-12-07', amount: 40 }),
        receipt({ method: 'cheque', status: 'bounced', amount: 70 }),
        receipt({ date: '2026-11-01' }),
      ],
    );
    expect(balances.map((row) => row.balance)).toEqual([10_240, 1_500]);
  });
});

describe('expenses', () => {
  it('knows paid, to pay and reversed, and lets a reversal cancel out', () => {
    const rows = expenseRows([
      entry('now', { accountId: 'boc' }),
      entry('later', {}),
      entry('settled', {}),
      entry('pay_settled', { kind: 'payment', refId: 'settled', accountId: 'boc' }),
      entry('gone', {}),
      entry('rev_gone', { amount: -100, reversesId: 'gone' }),
    ]);
    expect(rows.map((row) => [row.id, row.status])).toEqual([
      ['now', 'paid'],
      ['later', 'unpaid'],
      ['settled', 'paid'],
      ['gone', 'reversed'],
    ]);
  });
});
