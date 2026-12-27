import { describe, expect, it } from 'vitest';
import { invoiceDoc, marketReturnDoc, paymentDoc, type RepIdentity } from './repDocs';

const rep: RepIdentity = {
  uid: 'rep1',
  companyId: 'c',
  distributorId: 'd1',
  vehicleId: 'v1',
  repCode: 'ABC',
  name: 'Rep',
};
const line = { productId: 'p1', code: 'A', name: 'A', qty: 2, unitPrice: 500, discountPercent: 0 };
const shop = { id: 's1', name: 'Shop', routeId: 'r1' };

describe('rep documents', () => {
  it('leaves a cash invoice unpaid so the payment alone settles it', () => {
    const doc = invoiceDoc(rep, {
      kind: 'sale',
      number: 'INV-ABC-000001',
      seq: 1,
      shop,
      lines: [line],
      payMode: 'cash',
      date: '2026-12-27',
      holdReason: '',
    });
    expect(doc).toMatchObject({ paymentType: 'cash', paidAmount: 0, total: 1000 });
    expect(doc).not.toHaveProperty('creditOverride');
  });

  it('marks a later-dated cheque as post dated and drops cheque fields for cash', () => {
    const input = {
      customerId: 's1',
      amount: 100,
      method: 'cheque' as const,
      reference: '',
      chequeNo: ' 123 ',
      chequeDate: '2027-01-10',
      bank: 'BOC',
      note: '',
      allocations: [],
      date: '2026-12-27',
    };
    expect(paymentDoc(rep, input)).toMatchObject({ postDated: true, chequeNo: '123' });
    expect(paymentDoc(rep, { ...input, method: 'cash' })).toMatchObject({
      chequeNo: '',
      bank: '',
      postDated: false,
    });
  });

  it('totals a market return at cost and at price', () => {
    const doc = marketReturnDoc(rep, {
      returnNo: 'MR-1',
      customerId: 's1',
      date: '2026-12-27',
      note: '',
      lines: [
        {
          productId: 'p1',
          name: 'A',
          qty: 3,
          reason: 'expired',
          batchNo: '',
          expiryDate: '',
          unitCost: 100,
          unitPrice: 150,
        },
      ],
    });
    expect(doc).toMatchObject({ totalAtCost: 300, totalAtPrice: 450, status: 'collected' });
  });
});
