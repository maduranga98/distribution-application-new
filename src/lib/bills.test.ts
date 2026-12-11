import { describe, expect, it } from 'vitest';
import {
  billBalance,
  billPaid,
  billTone,
  billsCsv,
  buildBillTimeline,
  daysOverdue,
  filterBills,
  hasFilters,
  isOverdue,
  NO_FILTERS,
  parseAllocation,
  parseBill,
  parseCreditWarning,
  summarizeBills,
  type Bill,
} from './bills';
import { t } from './i18n';

function bill(overrides: Partial<Bill> = {}): Bill {
  return {
    id: 'DB-000001',
    billNo: 'DB-000001',
    distributorId: 'd1',
    distributorName: 'Kandy Traders',
    orderId: 'o1',
    orderNo: 'ORD-000123',
    source: 'order',
    items: [],
    totals: {
      subtotal: 100_000,
      tradeDiscount: 10_000,
      vatableAmount: 90_000,
      vat: 16_200,
      total: 106_200,
    },
    vatRate: 18,
    tradeDiscountPercent: 10,
    paymentTermsDays: 30,
    issueDate: '2026-11-01',
    dueDate: '2026-12-01',
    status: 'issued',
    paidAmount: 0,
    note: '',
    noticeCount: 0,
    creditOverride: null,
    cancelReason: '',
    history: [],
    createdBy: 'u1',
    createdAt: new Date('2026-11-01T05:00:00Z'),
    ...overrides,
  };
}

describe('parseBill', () => {
  it('reads a stored bill', () => {
    const parsed = parseBill('DB-000045', {
      type: 'distributor_sale',
      billNo: 'DB-000045',
      distributorId: 'd1',
      distributorName: 'Kandy Traders',
      orderId: 'o1',
      orderNo: 'ORD-000123',
      source: 'order',
      items: [
        {
          productId: 'p1',
          code: 'P1',
          name: 'Soap',
          qty: 3,
          unitPrice: 1_000,
          lineDiscount: 100,
          lineTotal: 2_900,
          vatApplicable: false,
        },
      ],
      totals: { subtotal: 2_900, tradeDiscount: 290, vatableAmount: 0, vat: 0, total: 2_610 },
      vatRate: 18,
      tradeDiscountPercent: 10,
      paymentTermsDays: 30,
      issueDate: '2026-12-11',
      dueDate: '2027-01-10',
      status: 'part_paid',
      paidAmount: 1_000,
      history: [
        { type: 'issued', by: 'u1', at: new Date('2026-12-11T05:00:00Z'), note: 'ORD-000123' },
      ],
      creditOverride: { reason: 'Prepaid', balance: 1, creditLimit: 2, billTotal: 3, overBy: 4 },
    });
    expect(parsed).toMatchObject({
      id: 'DB-000045',
      billNo: 'DB-000045',
      status: 'part_paid',
      paidAmount: 1_000,
      totals: { subtotal: 2_900, total: 2_610 },
      creditOverride: { reason: 'Prepaid', overBy: 4 },
    });
    expect(parsed.items[0]).toMatchObject({ lineDiscount: 100, vatApplicable: false });
    expect(parsed.history[0]?.type).toBe('issued');
  });

  it('survives a damaged document', () => {
    const parsed = parseBill('x', {
      status: 'weird',
      items: [1, null],
      totals: 5,
      history: ['no'],
    });
    expect(parsed).toMatchObject({
      id: 'x',
      billNo: 'x',
      status: 'issued',
      items: [],
      history: [],
      orderId: null,
      creditOverride: null,
      totals: { total: 0 },
    });
    expect(parseBill('y', null).vatRate).toBe(18);
  });

  it('reads a payment allocation', () => {
    expect(
      parseAllocation('a1', { paymentId: 'p1', billId: 'DB-1', amount: 500, method: 'cash' }),
    ).toMatchObject({
      paymentId: 'p1',
      amount: 500,
      method: 'cash',
    });
  });
});

describe('balance and overdue', () => {
  it('owes the total less what was paid, and nothing once cancelled', () => {
    expect(billBalance(bill())).toBe(106_200);
    expect(billBalance(bill({ status: 'part_paid', paidAmount: 6_200 }))).toBe(100_000);
    expect(billBalance(bill({ status: 'paid', paidAmount: 106_200 }))).toBe(0);
    expect(billBalance(bill({ status: 'paid', paidAmount: 999_999 }))).toBe(0);
    expect(billBalance(bill({ status: 'cancelled' }))).toBe(0);
    expect(billPaid(bill({ status: 'cancelled', paidAmount: 5 }))).toBe(0);
    expect(billPaid(bill({ paidAmount: 999_999 }))).toBe(106_200);
  });

  it('is overdue only after the due date and only while money is owed', () => {
    expect(isOverdue(bill(), '2026-12-01')).toBe(false);
    expect(isOverdue(bill(), '2026-12-02')).toBe(true);
    expect(isOverdue(bill({ status: 'paid', paidAmount: 106_200 }), '2027-06-01')).toBe(false);
    expect(isOverdue(bill({ status: 'cancelled' }), '2027-06-01')).toBe(false);
    expect(isOverdue(bill({ status: 'part_paid', paidAmount: 1 }), '2026-12-02')).toBe(true);
    expect(isOverdue(bill({ dueDate: '' }), '2027-06-01')).toBe(false);
  });

  it('counts the days past due', () => {
    expect(daysOverdue(bill(), '2026-12-01')).toBe(0);
    expect(daysOverdue(bill(), '2026-12-02')).toBe(1);
    expect(daysOverdue(bill({ dueDate: '2026-02-27' }), '2026-03-02')).toBe(3);
    expect(daysOverdue(bill({ status: 'paid', paidAmount: 106_200 }), '2027-01-01')).toBe(0);
  });

  it('colours each status, and overdue wins', () => {
    expect(billTone('issued', false)).toBe('accent');
    expect(billTone('part_paid', false)).toBe('warning');
    expect(billTone('paid', false)).toBe('success');
    expect(billTone('cancelled', false)).toBe('neutral');
    expect(billTone('part_paid', true)).toBe('danger');
  });
});

describe('filterBills', () => {
  const bills = [
    bill({ id: 'a', distributorId: 'd1', issueDate: '2026-11-01', dueDate: '2026-12-01' }),
    bill({
      id: 'b',
      distributorId: 'd2',
      issueDate: '2026-11-15',
      dueDate: '2026-12-15',
      status: 'paid',
      paidAmount: 106_200,
    }),
    bill({
      id: 'c',
      distributorId: 'd1',
      issueDate: '2026-12-05',
      dueDate: '2027-01-04',
      status: 'cancelled',
    }),
    bill({
      id: 'd',
      distributorId: 'd2',
      issueDate: '2026-10-01',
      dueDate: '2026-10-31',
      status: 'part_paid',
      paidAmount: 10,
    }),
  ];
  const ids = (filters: Partial<typeof NO_FILTERS>) =>
    filterBills(bills, { ...NO_FILTERS, ...filters }, '2026-12-10').map((entry) => entry.id);

  it('shows everything with no filter', () => {
    expect(ids({})).toEqual(['a', 'b', 'c', 'd']);
    expect(hasFilters(NO_FILTERS)).toBe(false);
  });

  it('filters by distributor and status', () => {
    expect(ids({ distributorId: 'd1' })).toEqual(['a', 'c']);
    expect(ids({ status: 'paid' })).toEqual(['b']);
    expect(ids({ distributorId: 'd2', status: 'part_paid' })).toEqual(['d']);
    expect(hasFilters({ ...NO_FILTERS, status: 'paid' })).toBe(true);
  });

  it('filters overdue bills', () => {
    expect(ids({ overdueOnly: true })).toEqual(['a', 'd']);
  });

  it('filters by an inclusive range of issue dates, open at either end', () => {
    expect(ids({ from: '2026-11-01', to: '2026-11-15' })).toEqual(['a', 'b']);
    expect(ids({ from: '2026-11-16' })).toEqual(['c']);
    expect(ids({ to: '2026-10-31' })).toEqual(['d']);
  });

  it('combines the filters', () => {
    expect(
      ids({ distributorId: 'd2', overdueOnly: true, from: '2026-09-01', to: '2026-10-31' }),
    ).toEqual(['d']);
  });
});

describe('summarizeBills', () => {
  it('adds up total, paid and balance and leaves cancelled bills out of the money', () => {
    const summary = summarizeBills([
      bill({ id: 'a' }),
      bill({ id: 'b', status: 'part_paid', paidAmount: 6_200 }),
      bill({ id: 'c', status: 'paid', paidAmount: 106_200 }),
      bill({ id: 'd', status: 'cancelled', paidAmount: 0 }),
    ]);
    expect(summary).toEqual({
      count: 4,
      cancelled: 1,
      total: 318_600,
      paid: 112_400,
      balance: 206_200,
    });
  });

  it('is all zero for no bills', () => {
    expect(summarizeBills([])).toEqual({ count: 0, cancelled: 0, total: 0, paid: 0, balance: 0 });
  });
});

describe('billsCsv', () => {
  it('writes a row per bill and a totals row, money as plain decimals', () => {
    const csv = billsCsv(
      [
        bill(),
        bill({
          id: 'b',
          billNo: 'DB-000002',
          orderNo: '',
          status: 'paid',
          paidAmount: 106_200,
          distributorName: 'Smith, "Co"',
        }),
      ],
      '2026-12-10',
      t,
    );
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('Bill no,Distributor,Order,Date,Due date,Total,Paid,Balance,Status');
    expect(lines[1]).toBe(
      'DB-000001,Kandy Traders,ORD-000123,2026-11-01,2026-12-01,1062.00,0.00,1062.00,Issued (Overdue)',
    );
    expect(lines[2]).toBe(
      'DB-000002,"Smith, ""Co""",,2026-11-01,2026-12-01,1062.00,1062.00,0.00,Paid',
    );
    expect(lines[3]).toBe('Totals,,,,,2124.00,1062.00,1062.00,');
    expect(lines).toHaveLength(4);
  });
});

describe('buildBillTimeline', () => {
  it('orders everything that happened, and ends overdue when it is', () => {
    const timeline = buildBillTimeline(
      bill({
        history: [
          { type: 'issued', by: 'u1', at: new Date('2026-11-01T05:00:00Z'), note: 'ORD-000123' },
          { type: 'notice_sent', by: 'u1', at: new Date('2026-11-20T05:00:00Z'), note: 'email' },
        ],
      }),
      [
        parseAllocation('a1', {
          paymentId: 'p1',
          billId: 'DB-000001',
          amount: 500,
          reference: 'CHQ 77',
          createdAt: new Date('2026-11-10T05:00:00Z'),
        }),
      ],
      '2026-12-10',
    );
    expect(timeline.map((entry) => entry.kind)).toEqual(['issued', 'payment', 'notice', 'overdue']);
    expect(timeline[1]).toMatchObject({ amount: 500, note: 'CHQ 77' });
    expect(timeline[3]?.note).toBe('2026-12-01');
  });

  it('has no overdue entry for a paid or cancelled bill', () => {
    expect(
      buildBillTimeline(bill({ status: 'paid', paidAmount: 106_200 }), [], '2027-01-01'),
    ).toEqual([]);
    const cancelled = buildBillTimeline(
      bill({
        status: 'cancelled',
        history: [{ type: 'cancelled', by: 'u1', at: new Date(), note: 'Wrong' }],
      }),
      [],
      '2027-01-01',
    );
    expect(cancelled.map((entry) => entry.kind)).toEqual(['cancelled']);
  });
});

describe('parseCreditWarning', () => {
  it('reads the details of a credit_limit_exceeded error', () => {
    expect(
      parseCreditWarning({
        code: 'credit_limit_exceeded',
        balance: 100,
        creditLimit: 150,
        billTotal: 80,
        overBy: 30,
        mode: 'block',
        canOverride: true,
      }),
    ).toEqual({
      balance: 100,
      creditLimit: 150,
      billTotal: 80,
      overBy: 30,
      mode: 'block',
      canOverride: true,
    });
  });

  it('is null for any other error', () => {
    expect(parseCreditWarning({ code: 'wrong_status' })).toBeNull();
    expect(parseCreditWarning(null)).toBeNull();
    expect(parseCreditWarning('credit_limit_exceeded')).toBeNull();
  });
});
