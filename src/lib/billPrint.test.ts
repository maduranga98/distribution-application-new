import { describe, expect, it } from 'vitest';
import type { Bill } from './bills';
import { billPdfFileName, buildBillPrint, type BillPrintInput } from './billPrint';

function bill(overrides: Partial<Bill> = {}): Bill {
  return {
    id: 'DB-000045',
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
        qty: 8,
        unitPrice: 10_000,
        lineDiscount: 0,
        lineTotal: 80_000,
        vatApplicable: true,
      },
      {
        productId: 'p2',
        code: 'P2',
        name: 'Salt',
        qty: 5,
        unitPrice: 2_000,
        lineDiscount: 500,
        lineTotal: 9_500,
        vatApplicable: false,
      },
    ],
    totals: {
      subtotal: 89_500,
      tradeDiscount: 8_950,
      vatableAmount: 71_600,
      vat: 12_888,
      total: 93_438,
    },
    vatRate: 18,
    tradeDiscountPercent: 10,
    paymentTermsDays: 30,
    issueDate: '2026-12-11',
    dueDate: '2027-01-10',
    status: 'issued',
    paidAmount: 0,
    note: 'Deliver to the Kandy depot',
    noticeCount: 0,
    creditOverride: null,
    cancelReason: '',
    history: [],
    createdBy: 'u1',
    createdAt: null,
    ...overrides,
  };
}

function input(overrides: Partial<BillPrintInput> = {}): BillPrintInput {
  return {
    bill: bill(),
    company: {
      name: 'Ceylon Foods',
      legalName: 'Ceylon Foods (Pvt) Ltd',
      address: '12 Galle Road, Colombo 3',
      phone: '+94112345678',
      email: 'accounts@ceylonfoods.lk',
      vatRegNo: '114455667-7000',
    },
    bank: {
      bankName: 'Bank of Ceylon',
      bankBranch: 'Colombo Main',
      bankAccountName: 'Ceylon Foods',
      bankAccountNo: '0012345678',
    },
    distributor: {
      name: 'Kandy Traders',
      address: '5 Peradeniya Rd, Kandy',
      phone: '+94812223344',
      vatNumber: '',
    },
    footer: 'Thank you for your business.',
    ...overrides,
  };
}

describe('buildBillPrint', () => {
  it('lists the company, the bill facts and the distributor', () => {
    const content = buildBillPrint(input());
    expect(content.billNo).toBe('DB-000045');
    expect(content.companyName).toBe('Ceylon Foods');
    expect(content.companyLines).toContain('VAT reg. 114455667-7000');
    expect(content.facts).toEqual([
      { label: 'Bill no', value: 'DB-000045' },
      { label: 'Date', value: '11 Dec 2026' },
      { label: 'Due date', value: '10 Jan 2027' },
      { label: 'Payment terms', value: '30 days' },
      { label: 'Order', value: 'ORD-000123' },
    ]);
    expect(content.partyLines).toEqual(['Kandy Traders', '5 Peradeniya Rd, Kandy', '+94812223344']);
  });

  it('has one table row per line with the discount and the VAT flag', () => {
    const { table } = buildBillPrint(input());
    expect(table.rows).toEqual([
      ['1', 'P1', 'Soap', '8', 'Rs. 100.00', '-', 'Rs. 800.00', 'Yes'],
      ['2', 'P2', 'Salt', '5', 'Rs. 20.00', 'Rs. 5.00', 'Rs. 95.00', 'No'],
    ]);
    expect(table.headers).toHaveLength(table.rows[0]?.length ?? 0);
  });

  it('breaks the totals down: discount, VAT at the bill rate, total', () => {
    const { totals } = buildBillPrint(input());
    expect(totals).toEqual([
      { label: 'Subtotal', value: 'Rs. 895.00' },
      { label: 'Trade discount (10%)', value: '-Rs. 89.50' },
      { label: 'Amount subject to VAT', value: 'Rs. 716.00' },
      { label: 'VAT (18%)', value: 'Rs. 128.88' },
      { label: 'Total', value: 'Rs. 934.38', strong: true },
    ]);
  });

  it('leaves out the discount line when there is none, and shows paid and balance when paid', () => {
    const content = buildBillPrint(
      input({
        bill: bill({
          totals: {
            subtotal: 1_000,
            tradeDiscount: 0,
            vatableAmount: 1_000,
            vat: 180,
            total: 1_180,
          },
          tradeDiscountPercent: 0,
          status: 'part_paid',
          paidAmount: 500,
        }),
      }),
    );
    expect(content.totals.map((row) => row.label)).toEqual([
      'Subtotal',
      'Amount subject to VAT',
      'VAT (18%)',
      'Total',
      'Paid',
      'Balance due',
    ]);
    expect(content.totals.at(-1)).toEqual({
      label: 'Balance due',
      value: 'Rs. 6.80',
      strong: true,
    });
  });

  it('prints the payment terms, the due date and the bank details', () => {
    const content = buildBillPrint(input());
    expect(content.terms).toEqual(['Payment within 30 days, by 10 Jan 2027.']);
    expect(content.bank).toEqual([
      'Bank of Ceylon',
      'Branch: Colombo Main',
      'Account name: Ceylon Foods',
      'Account no: 0012345678',
    ]);
    expect(content.notes).toEqual(['Deliver to the Kandy depot', 'Thank you for your business.']);
    expect(content.signatures).toEqual(['Prepared by', 'Received by (distributor)']);
  });

  it('leaves out bank lines that are not set and stamps a cancelled bill', () => {
    const content = buildBillPrint(
      input({
        bill: bill({ status: 'cancelled', orderNo: '' }),
        bank: { bankName: '', bankBranch: '', bankAccountName: '', bankAccountNo: '' },
      }),
    );
    expect(content.bank).toEqual([]);
    expect(content.stamp).toBe('CANCELLED');
    expect(content.facts.map((row) => row.label)).not.toContain('Order');
    expect(buildBillPrint(input()).stamp).toBeNull();
  });

  it('falls back to the name on the bill when the distributor is not loaded', () => {
    const content = buildBillPrint(
      input({ distributor: { name: '', address: '', phone: '', vatNumber: '' } }),
    );
    expect(content.partyLines).toEqual(['Kandy Traders']);
  });

  it('makes a safe file name', () => {
    expect(billPdfFileName({ billNo: 'DB-000045' })).toBe('DB-000045.pdf');
    expect(billPdfFileName({ billNo: 'DB/45 x' })).toBe('DB_45_x.pdf');
  });
});
