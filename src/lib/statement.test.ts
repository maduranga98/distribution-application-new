import { describe, expect, it } from 'vitest';
import type { AdjustmentSource, InvoiceSource } from './financeSources';
import { parsePayment } from './payments';
import { buildStatement, groupMovements, movementLabelKey, statementCsv } from './statement';

const invoice = (over: Partial<InvoiceSource>): InvoiceSource => ({
  id: 'i1',
  kind: 'sale',
  number: 'INV-1',
  partyId: 'c1',
  distributorId: 'd1',
  date: '2026-01-10',
  dueDate: '',
  total: 1000,
  paid: 0,
  due: 1000,
  cancelled: false,
  cancelledDate: '',
  createdAt: null,
  ...over,
});

const adjustment = (over: Partial<AdjustmentSource>): AdjustmentSource => ({
  id: 'a1',
  type: 'correction',
  partyType: 'customer',
  partyId: 'c1',
  distributorId: 'd1',
  amount: 50,
  date: '2026-01-12',
  reason: 'fix',
  createdBy: 'u',
  createdAt: null,
  ...over,
});

const payment = (id: string, over: Record<string, unknown>) =>
  parsePayment(id, {
    type: 'customer',
    partyId: 'c1',
    amount: 400,
    method: 'cash',
    createdAt: new Date('2026-01-11T05:00:00Z'),
    ...over,
  });

describe('groupMovements', () => {
  it('signs each kind and keeps customers and distributors apart', () => {
    const groups = groupMovements('customer', {
      invoices: [
        invoice({}),
        invoice({ id: 'r1', kind: 'return', total: 100, date: '2026-01-13' }),
        invoice({ id: 'b1', kind: 'bill', partyId: 'd1', total: 9999 }),
      ],
      payments: [payment('p1', {}), payment('p2', { type: 'distributor', partyId: 'd1' })],
      adjustments: [adjustment({}), adjustment({ id: 'a2', partyType: 'distributor', partyId: 'd1' })],
    });
    expect([...groups.keys()]).toEqual(['c1']);
    expect(groups.get('c1')?.map((m) => [m.kind, m.amount])).toEqual([
      ['sale', 1000],
      ['payment', -400],
      ['adjustment', 50],
      ['return', -100],
    ]);
  });

  it('puts a bounced payment back and nets out a cancelled bill', () => {
    const groups = groupMovements('distributor', {
      invoices: [
        invoice({ id: 'b1', kind: 'bill', partyId: 'd1', total: 700, cancelled: true, cancelledDate: '2026-01-15' }),
      ],
      payments: [
        payment('p1', {
          type: 'distributor',
          partyId: 'd1',
          status: 'bounced',
          statusChangedAt: new Date('2026-01-20T05:00:00Z'),
        }),
      ],
      adjustments: [],
    });
    const list = groups.get('d1') ?? [];
    expect(list.map((m) => m.kind)).toEqual(['bill', 'payment', 'bill_cancelled', 'payment_reversed']);
    expect(list.reduce((sum, m) => sum + m.amount, 0)).toBe(0);
  });
});

describe('buildStatement', () => {
  const groups = groupMovements('customer', {
    invoices: [invoice({}), invoice({ id: 'i2', number: 'INV-2', date: '2026-02-05', total: 300 })],
    payments: [payment('p1', {})],
    adjustments: [],
  });
  const movements = groups.get('c1') ?? [];

  it('anchors the opening balance on the stored balance', () => {
    // 1000 - 400 + 300 = 900 owed now.
    const statement = buildStatement(movements, 900, '2026-01-11', '2026-01-31');
    expect(statement.opening).toBe(1000);
    expect(statement.lines.map((l) => l.balance)).toEqual([600]);
    expect(statement.debits).toBe(0);
    expect(statement.credits).toBe(400);
    expect(statement.closing).toBe(600);
  });

  it('closes on the stored balance when the range reaches today', () => {
    const statement = buildStatement(movements, 900, '2026-01-01', '2026-12-31');
    expect(statement.opening).toBe(0);
    expect(statement.closing).toBe(900);
  });

  it('exports every line plus opening and closing', () => {
    const statement = buildStatement(movements, 900, '2026-01-01', '2026-12-31');
    expect(statementCsv(statement, (key) => key).split('\n')).toHaveLength(2 + 3 + 1);
  });
});

describe('movementLabelKey', () => {
  it('names a credit note as a credit note and everything else by its kind', () => {
    expect(movementLabelKey({ kind: 'adjustment', adjustmentType: 'credit_note' })).toBe(
      'adjust.type.creditNote',
    );
    expect(movementLabelKey({ kind: 'adjustment', adjustmentType: 'correction' })).toBe(
      'statement.kind.adjustment',
    );
    expect(movementLabelKey({ kind: 'bill' })).toBe('statement.kind.bill');
  });
});
