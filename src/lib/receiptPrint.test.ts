import { describe, expect, it } from 'vitest';
import { buildReceipt, receiptFileName } from './receiptPrint';
import { parsePayment } from './payments';

const company = {
  name: 'Acme',
  legalName: 'Acme (Pvt) Ltd',
  address: 'Colombo',
  phone: '011',
  email: '',
  vatRegNo: '',
};

describe('buildReceipt', () => {
  it('lists the bills and what is left on account', () => {
    const payment = parsePayment('p1', {
      type: 'distributor',
      partyId: 'd1',
      amount: 150000,
      method: 'cheque',
      chequeNo: '000111',
      bank: 'BOC',
      chequeDate: '2026-12-20',
      postDated: true,
      receiptNo: 'RC-000007',
      createdAt: new Date('2026-12-12T05:00:00Z'),
    });
    const content = buildReceipt({
      payment,
      company,
      party: { name: 'North Dist', address: 'Jaffna', phone: '' },
      allocations: [{ number: 'DB-000001', amount: 100000 }],
    });
    expect(content.receiptNo).toBe('RC-000007');
    expect(content.allocationRows).toEqual([['DB-000001', 'Rs. 1,000.00']]);
    expect(content.onAccount).toBe('Rs. 500.00');
    expect(content.facts.map((f) => f.value).join('|')).toContain('000111');
    expect(content.partyLines).toEqual(['North Dist', 'Jaffna']);
    expect(content.stamp).toBe('');
  });

  it('stamps a bounced receipt and has no on-account line when fully allocated', () => {
    const payment = parsePayment('p2', { amount: 100, method: 'cash', status: 'bounced' });
    const content = buildReceipt({
      payment,
      company,
      party: { name: 'x', address: '', phone: '' },
      allocations: [{ number: 'B', amount: 100 }],
    });
    expect(content.stamp).not.toBe('');
    expect(content.onAccount).toBe('');
  });

  it('names the file after the receipt number', () => {
    expect(receiptFileName({ id: 'p', receiptNo: 'RC-000001' })).toBe('RC-000001.pdf');
    expect(receiptFileName({ id: 'p', receiptNo: '' })).toBe('receipt-p.pdf');
  });
});
