import { describe, expect, it } from 'vitest';
import {
  bankLabel,
  bounceChargeTotal,
  bounceHistory,
  chequeCounts,
  depositSummary,
  isDepositable,
  normaliseLast4,
  parseDeposit,
  slipCsv,
  slipFileName,
  slipRows,
  slipTotal,
  type ChequeDeposit,
} from './cheques';
import { parsePayment, type Payment } from './payments';

const TODAY = '2026-12-13';

function cheque(id: string, patch: Record<string, unknown> = {}): Payment {
  return parsePayment(id, {
    type: 'customer',
    partyId: 'c1',
    distributorId: 'd1',
    amount: 100_000,
    method: 'cheque',
    status: 'received',
    chequeNo: id,
    chequeDate: '2026-12-12',
    ...patch,
  });
}

describe('chequeCounts', () => {
  it('counts due today, due tomorrow and stale cheques that are still received', () => {
    const rows = [
      cheque('a', { chequeDate: TODAY }),
      cheque('b', { chequeDate: '2026-12-14' }),
      cheque('c', { chequeDate: '2026-12-05' }),
      cheque('d', { chequeDate: '2026-12-06' }),
      cheque('e', { chequeDate: '2026-12-20' }),
      cheque('f', { chequeDate: TODAY, status: 'banked' }),
      cheque('g', { chequeDate: '2026-11-01', status: 'bounced' }),
      cheque('h', { chequeDate: TODAY, method: 'cash' }),
    ];
    expect(chequeCounts(rows, TODAY)).toEqual({ dueToday: 1, dueTomorrow: 1, stale: 1 });
  });

  it('is zero for an empty list', () => {
    expect(chequeCounts([], TODAY)).toEqual({ dueToday: 0, dueTomorrow: 0, stale: 0 });
  });
});

describe('isDepositable', () => {
  it('accepts a received cheque dated today or earlier', () => {
    expect(isDepositable(cheque('a', { chequeDate: TODAY }), TODAY)).toBe(true);
    expect(isDepositable(cheque('a'), TODAY)).toBe(true);
  });
  it('refuses post-dated, banked, bounced, cancelled, slipped and non-cheques', () => {
    expect(isDepositable(cheque('a', { chequeDate: '2026-12-14' }), TODAY)).toBe(false);
    for (const status of ['banked', 'bounced', 'cancelled']) {
      expect(isDepositable(cheque('a', { status }), TODAY)).toBe(false);
    }
    expect(isDepositable(cheque('a', { chequeDepositId: 'dep1' }), TODAY)).toBe(false);
    expect(isDepositable(cheque('a', { method: 'cash' }), TODAY)).toBe(false);
  });
});

describe('depositSummary', () => {
  it('adds cents and lists the distributors once', () => {
    expect(depositSummary([cheque('a'), cheque('b', { amount: 25_050 })])).toEqual({
      count: 2,
      total: 125_050,
      distributorIds: ['d1'],
    });
    expect(
      depositSummary([cheque('a'), cheque('b', { distributorId: 'd2' })]).distributorIds,
    ).toEqual(['d1', 'd2']);
  });
});

describe('normaliseLast4', () => {
  it('accepts exactly four digits or nothing', () => {
    expect(normaliseLast4(' 4321 ')).toBe('4321');
    expect(normaliseLast4('')).toBe('');
    expect(normaliseLast4('432')).toBeNull();
    expect(normaliseLast4('12345678')).toBeNull();
    expect(normaliseLast4('43a1')).toBeNull();
  });
});

describe('slip', () => {
  const deposit: ChequeDeposit = parseDeposit('dep1', {
    depositNo: 'DEP-000007',
    distributorId: 'd1',
    bankName: 'Sampath Bank',
    accountLast4: '4321',
    date: TODAY,
    paymentIds: ['a', 'b', 7],
    totalAmount: 350_000,
    chequeCount: 2,
  });

  it('parses tolerantly', () => {
    expect(deposit.paymentIds).toEqual(['a', 'b']);
    expect(parseDeposit('x', null)).toMatchObject({
      depositNo: '',
      totalAmount: 0,
      paymentIds: [],
    });
  });

  it('sorts lines by cheque number (numerically) and totals them', () => {
    const rows = slipRows([cheque('10', { amount: 5 }), cheque('9', { amount: 7 })], () => 'Shop');
    expect(rows.map((row) => row.chequeNo)).toEqual(['9', '10']);
    expect(slipTotal(rows)).toBe(12);
  });

  it('labels the bank with the last four digits only', () => {
    expect(bankLabel(deposit)).toBe('Sampath Bank ••4321');
    expect(bankLabel({ bankName: 'BOC', accountLast4: '' })).toBe('BOC');
  });

  it('exports CSV with decimals and a total line, and guards formulas', () => {
    const rows = slipRows(
      [cheque('1', { amount: 100_050 }), cheque('2', { amount: 250_000 })],
      (p) => (p.id === '1' ? '=Shop' : 'Kamal, Stores'),
    );
    const csv = slipCsv(deposit, rows, {
      depositNo: 'Deposit',
      bank: 'Bank',
      date: 'Date',
      chequeNo: 'Cheque',
      drawer: 'Drawer',
      chequeDate: 'Cheque date',
      amount: 'Amount',
      total: 'Total',
    });
    expect(csv.split('\r\n')).toEqual([
      'Deposit,DEP-000007',
      'Bank,Sampath Bank ••4321',
      `Date,${TODAY}`,
      '',
      'Cheque,Drawer,Cheque date,Amount',
      "1,'=Shop,2026-12-12,1000.50",
      '2,"Kamal, Stores",2026-12-12,2500.00',
      'Total,,,3500.50',
    ]);
  });

  it('names files after the slip number', () => {
    expect(slipFileName(deposit, 'pdf')).toBe('DEP-000007.pdf');
    expect(slipFileName({ depositNo: '', id: 'z' }, 'csv')).toBe('deposit-z.csv');
  });
});

describe('bounceHistory', () => {
  it('lists one shop bounced cheques, newest first, and totals the fees', () => {
    const rows = [
      cheque('a', { status: 'bounced', bouncedAt: '2026-11-01', bounceCharge: 15_000 }),
      cheque('b', { status: 'bounced', bouncedAt: '2026-12-01', bounceCharge: 10_000 }),
      cheque('c', { status: 'bounced', partyId: 'c2', bouncedAt: '2026-12-05' }),
      cheque('d', { status: 'banked' }),
      cheque('e', { status: 'bounced', type: 'distributor' }),
    ];
    const history = bounceHistory(rows, 'c1');
    expect(history.map((row) => row.id)).toEqual(['b', 'a']);
    expect(bounceChargeTotal(history)).toBe(25_000);
  });
});
