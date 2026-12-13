import { describe, expect, it } from 'vitest';
import { parseDeposit } from './cheques';
import { buildDeposit } from './depositPrint';
import { parsePayment } from './payments';

const deposit = parseDeposit('d', {
  depositNo: 'DEP-000003',
  distributorId: 'd1',
  bankName: 'BOC',
  accountLast4: '9876',
  date: '2026-12-13',
  totalAmount: 300_000,
  chequeCount: 2,
});
const pay = (id: string, chequeNo: string, amount: number) =>
  parsePayment(id, { method: 'cheque', chequeNo, amount, chequeDate: '2026-12-10', partyId: id });

describe('buildDeposit', () => {
  it('lists the cheques in order with a total and the masked account', () => {
    const content = buildDeposit({
      deposit,
      company: {
        name: 'Ceylon Foods',
        legalName: '',
        address: 'Colombo',
        phone: '',
        email: '',
        vatRegNo: '',
      },
      distributorName: 'Kandy Dist',
      payments: [pay('b', '200', 100_000), pay('a', '100', 200_000)],
      nameOf: (payment) => `Shop ${payment.id}`,
    });
    expect(content.depositNo).toBe('DEP-000003');
    expect(content.facts[0]?.value).toBe('BOC ••9876');
    expect(content.facts).toHaveLength(3);
    expect(content.rows.map((row) => row[1])).toEqual(['100', '200']);
    expect(content.rows[0]?.[2]).toBe('Shop a');
    expect(content.total).toMatch(/3,000\.00/);
    expect(content.headers).toHaveLength(5);
  });

  it('omits the distributor line when there is none', () => {
    const content = buildDeposit({
      deposit,
      company: { name: 'X', legalName: '', address: '', phone: '', email: '', vatRegNo: '' },
      distributorName: '',
      payments: [],
      nameOf: () => '',
    });
    expect(content.facts).toHaveLength(2);
    expect(content.rows).toEqual([]);
  });
});
