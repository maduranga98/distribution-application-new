import { describe, expect, it } from 'vitest';
import {
  autoAllocate,
  checkAllocations,
  chequeBucket,
  emptyPaymentForm,
  filterPayments,
  isPostDated,
  nextStatuses,
  NO_PAYMENT_FILTERS,
  oldestFirst,
  parsePayment,
  paymentFormSchema,
  paymentsCsv,
  summarizePayments,
  toPaymentWrite,
  type OpenBill,
} from './payments';

const bill = (id: string, date: string, due: number, dueDate = ''): OpenBill => ({
  id,
  number: `DB-${id}`,
  date,
  dueDate,
  total: due,
  due,
});

describe('parsePayment', () => {
  it('reads a stored payment tolerantly', () => {
    const payment = parsePayment('p1', {
      type: 'distributor',
      partyId: 'd1',
      amount: 5000,
      method: 'cheque',
      chequeNo: '123',
      allocations: [{ invoiceId: 'b1', amount: 5000 }, { invoiceId: '', amount: 5 }, 'x'],
      status: 'banked',
    });
    expect(payment).toMatchObject({
      id: 'p1',
      type: 'distributor',
      amount: 5000,
      method: 'cheque',
      status: 'banked',
      allocations: [{ invoiceId: 'b1', amount: 5000 }],
    });
  });

  it('falls back to safe values', () => {
    const payment = parsePayment('p2', null);
    expect(payment).toMatchObject({ type: 'customer', method: 'cash', status: 'received', amount: 0 });
  });
});

describe('cheques', () => {
  it('detects post-dated cheques', () => {
    expect(isPostDated('2026-12-20', '2026-12-12')).toBe(true);
    expect(isPostDated('2026-12-12', '2026-12-12')).toBe(false);
    expect(isPostDated('', '2026-12-12')).toBe(false);
  });

  it('buckets a cheque by status and date', () => {
    expect(chequeBucket({ status: 'received', chequeDate: '2026-12-20' }, '2026-12-12')).toBe('post_dated');
    expect(chequeBucket({ status: 'received', chequeDate: '2026-12-01' }, '2026-12-12')).toBe('ready');
    expect(chequeBucket({ status: 'banked', chequeDate: '2026-12-20' }, '2026-12-12')).toBe('banked');
    expect(chequeBucket({ status: 'bounced', chequeDate: '' }, '2026-12-12')).toBe('bounced');
  });

  it('allows only valid next statuses', () => {
    expect(nextStatuses('received')).toEqual(['banked', 'bounced', 'cancelled']);
    expect(nextStatuses('banked')).toEqual(['bounced']);
    expect(nextStatuses('bounced')).toEqual([]);
    expect(nextStatuses('cancelled')).toEqual([]);
  });
});

describe('allocation', () => {
  const bills = [
    bill('c', '2026-03-01', 3000),
    bill('a', '2026-01-01', 1000),
    bill('b', '2026-02-01', 2000, '2026-02-15'),
  ];

  it('orders oldest first by due date, falling back to the issue date', () => {
    expect(oldestFirst(bills).map((b) => b.id)).toEqual(['a', 'b', 'c']);
  });

  it('allocates oldest first and leaves the rest on account', () => {
    expect(autoAllocate(bills, 2500)).toEqual([
      { invoiceId: 'a', amount: 1000 },
      { invoiceId: 'b', amount: 1500 },
    ]);
    expect(autoAllocate(bills, 10000)).toHaveLength(3);
    expect(autoAllocate(bills, 0)).toEqual([]);
  });

  it('flags allocations that cannot be saved', () => {
    expect(checkAllocations([{ invoiceId: 'a', amount: 1000 }], bills, 1000)).toBeNull();
    expect(checkAllocations([{ invoiceId: 'a', amount: 1001 }], bills, 5000)).toBe('exceeds_due');
    expect(checkAllocations([{ invoiceId: 'a', amount: 1000 }], bills, 500)).toBe('exceeds_payment');
    expect(checkAllocations([{ invoiceId: 'zz', amount: 1 }], bills, 500)).toBe('unknown_bill');
  });
});

describe('payment form', () => {
  const base = { ...emptyPaymentForm('d1'), amount: 10000 };

  it('accepts cash', () => {
    expect(paymentFormSchema.safeParse(base).success).toBe(true);
  });

  it('needs a distributor and a positive whole amount', () => {
    expect(paymentFormSchema.safeParse({ ...base, distributorId: '' }).success).toBe(false);
    expect(paymentFormSchema.safeParse({ ...base, amount: 0 }).success).toBe(false);
    expect(paymentFormSchema.safeParse({ ...base, amount: 10.5 }).success).toBe(false);
  });

  it('needs a number and date for a cheque and a reference for a transfer', () => {
    const cheque = paymentFormSchema.safeParse({ ...base, method: 'cheque' });
    expect(cheque.success).toBe(false);
    expect(
      paymentFormSchema.safeParse({
        ...base,
        method: 'cheque',
        chequeNo: '000123',
        chequeDate: '2026-12-20',
      }).success,
    ).toBe(true);
    expect(paymentFormSchema.safeParse({ ...base, method: 'bank_transfer' }).success).toBe(false);
    expect(
      paymentFormSchema.safeParse({ ...base, method: 'bank_transfer', reference: 'TT1' }).success,
    ).toBe(true);
  });

  it('builds the document with the post-dated flag and only the fields of its method', () => {
    const write = toPaymentWrite(
      { ...base, method: 'cheque', chequeNo: '1', chequeDate: '2026-12-20', bank: 'BOC', reference: 'x' },
      [{ invoiceId: 'a', amount: 0 }, { invoiceId: 'b', amount: 100 }],
      '2026-12-12',
    );
    expect(write).toMatchObject({
      type: 'distributor',
      partyId: 'd1',
      distributorId: 'd1',
      postDated: true,
      status: 'received',
      allocations: [{ invoiceId: 'b', amount: 100 }],
    });
    const cash = toPaymentWrite({ ...base, chequeNo: '9', bank: 'x' }, [], '2026-12-12');
    expect(cash).toMatchObject({ chequeNo: '', chequeDate: '', bank: '', postDated: false });
  });
});

describe('list helpers', () => {
  const rows = [
    parsePayment('1', { type: 'distributor', partyId: 'd1', amount: 100, method: 'cash', status: 'received' }),
    parsePayment('2', { type: 'customer', partyId: 'c1', amount: 200, method: 'cheque', status: 'bounced' }),
    parsePayment('3', { type: 'customer', partyId: 'c1', amount: 300, method: 'cash', status: 'banked' }),
  ];

  it('filters and summarises', () => {
    expect(filterPayments(rows, { ...NO_PAYMENT_FILTERS, method: 'cheque' })).toHaveLength(1);
    expect(filterPayments(rows, { ...NO_PAYMENT_FILTERS, type: 'customer' })).toHaveLength(2);
    expect(summarizePayments(rows)).toEqual({ count: 3, received: 400, bounced: 200 });
  });

  it('exports CSV with decimal amounts', () => {
    const csv = paymentsCsv(rows, (p) => p.partyId, (key) => key);
    expect(csv.split('\n')).toHaveLength(4);
    expect(csv).toContain('1.00');
  });
});
