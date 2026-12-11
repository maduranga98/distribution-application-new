import { describe, expect, it } from 'vitest';
import {
  buildLedger,
  closingBalance,
  lastBillDate,
  outstandingBills,
  parseAdjustmentEntry,
  parseInvoiceEntry,
  parsePaymentEntry,
  parseReturnEntry,
  type LedgerSource,
} from './customerLedger';

const day = (date: string) => new Date(`${date}T00:00:00.000+05:30`);

function invoice(id: string, date: string, total: number, extra: Record<string, unknown> = {}) {
  return parseInvoiceEntry(id, { number: `DB-${id}`, total, createdAt: day(date), ...extra });
}

describe('parsing', () => {
  it('reads an invoice with its unpaid amount', () => {
    const entry = invoice('1', '2026-12-01', 100_000, {
      paidAmount: 30_000,
      dueDate: '2026-12-31',
    });
    expect(entry).toMatchObject({ kind: 'invoice', amount: 100_000, due: 70_000, number: 'DB-1' });
    expect(entry.dueDate).toBe('2026-12-31');
  });

  it('prefers an explicit balanceDue and never goes below zero', () => {
    expect(invoice('1', '2026-12-01', 100_000, { balanceDue: 25_000 }).due).toBe(25_000);
    expect(invoice('1', '2026-12-01', 100_000, { paidAmount: 150_000 }).due).toBe(0);
  });

  it('reads a date string when there is no timestamp', () => {
    const entry = parsePaymentEntry('p1', { amount: 5000, date: '2026-12-05', method: 'cash' });
    expect(entry.date?.toISOString()).toBe('2026-12-04T18:30:00.000Z');
    expect(entry.note).toBe('cash');
  });

  it('reads a return total or amount, and flags voided documents', () => {
    expect(parseReturnEntry('r1', { total: 2000 }).amount).toBe(2000);
    expect(parseReturnEntry('r1', { amount: 1500 }).amount).toBe(1500);
    expect(parseInvoiceEntry('i1', { total: 1, status: 'Cancelled' }).voided).toBe(true);
  });

  it('keeps only opening adjustments', () => {
    expect(parseAdjustmentEntry('a1', { type: 'opening', amount: 9000 })?.kind).toBe('opening');
    expect(parseAdjustmentEntry('a2', { type: 'writeoff', amount: 9000 })).toBeNull();
  });
});

describe('buildLedger', () => {
  const sources: LedgerSource[] = [
    parsePaymentEntry('p1', { amount: 40_000, createdAt: day('2026-12-03') }),
    invoice('2', '2026-12-02', 50_000),
    parseAdjustmentEntry('o1', {
      type: 'opening',
      amount: 100_000,
      createdAt: day('2026-12-01'),
    }) as LedgerSource,
    invoice('3', '2026-12-04', 20_000),
    parseReturnEntry('r1', { total: 5_000, createdAt: day('2026-12-05') }),
  ];

  it('orders by date and keeps a running balance', () => {
    const rows = buildLedger(sources);
    expect(rows.map((row) => row.kind)).toEqual([
      'opening',
      'invoice',
      'payment',
      'invoice',
      'return',
    ]);
    expect(rows.map((row) => row.balance)).toEqual([100_000, 150_000, 110_000, 130_000, 125_000]);
    expect(closingBalance(rows)).toBe(125_000);
  });

  it('puts charges in debit and credits in credit', () => {
    const rows = buildLedger(sources);
    expect(rows[1]).toMatchObject({ debit: 50_000, credit: 0 });
    expect(rows[2]).toMatchObject({ debit: 0, credit: 40_000 });
  });

  it('orders same-day entries opening, bill, return, payment', () => {
    const same = [
      parsePaymentEntry('p', { amount: 10, createdAt: day('2026-12-01') }),
      parseReturnEntry('r', { total: 10, createdAt: day('2026-12-01') }),
      invoice('i', '2026-12-01', 100),
    ];
    expect(buildLedger(same).map((row) => row.kind)).toEqual(['invoice', 'return', 'payment']);
  });

  it('leaves voided entries out', () => {
    const rows = buildLedger([
      invoice('1', '2026-12-01', 100, { status: 'void' }),
      invoice('2', '2026-12-02', 50),
    ]);
    expect(rows).toHaveLength(1);
    expect(closingBalance(rows)).toBe(50);
  });

  it('treats a negative opening balance as a credit', () => {
    const rows = buildLedger([
      parseAdjustmentEntry('o', {
        type: 'opening',
        amount: -3000,
        createdAt: day('2026-12-01'),
      }) as LedgerSource,
    ]);
    expect(rows[0]).toMatchObject({ debit: 0, credit: 3000, balance: -3000 });
  });

  it('has a zero closing balance for an empty ledger', () => {
    expect(buildLedger([])).toEqual([]);
    expect(closingBalance([])).toBe(0);
  });
});

describe('outstandingBills', () => {
  const now = new Date('2026-12-11T00:00:00.000Z');

  it('lists unpaid invoices oldest first with their age', () => {
    const bills = outstandingBills(
      [
        invoice('2', '2026-12-05', 40_000, { paidAmount: 10_000 }),
        invoice('1', '2026-11-01', 90_000),
        invoice('3', '2026-12-08', 10_000, { paidAmount: 10_000 }),
        parsePaymentEntry('p', { amount: 1, createdAt: day('2026-12-09') }),
        invoice('4', '2026-12-09', 5_000, { status: 'void' }),
      ],
      now,
    );
    expect(bills.map((bill) => bill.id)).toEqual(['1', '2']);
    expect(bills[1]).toMatchObject({ due: 30_000, total: 40_000 });
    expect(bills[0]?.ageDays).toBe(40);
  });
});

describe('lastBillDate', () => {
  it('finds the latest non-voided invoice', () => {
    const last = lastBillDate([
      invoice('1', '2026-11-01', 1),
      invoice('2', '2026-12-05', 1),
      invoice('3', '2026-12-09', 1, { status: 'void' }),
    ]);
    expect(last?.toISOString()).toBe(day('2026-12-05').toISOString());
    expect(lastBillDate([])).toBeNull();
  });
});
