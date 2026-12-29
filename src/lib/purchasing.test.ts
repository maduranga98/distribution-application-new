import { describe, expect, it } from 'vitest';
import { parseCompanyEntry } from './companyAccounts';
import {
  dueDateFor,
  isEditableOrder,
  lineAmount,
  outstanding,
  parsePurchaseOrder,
  parsePurchaseReceipt,
  supplierBills,
  supplierSchema,
  supplierTotals,
  toSupplierValues,
} from './purchasing';

const receipt = (id: string, extra: Record<string, unknown> = {}) =>
  parsePurchaseReceipt(id, {
    supplierId: 's1',
    total: 1000,
    billId: `pur_${id}`,
    dueDate: '2026-12-10',
    ...extra,
  });

const entry = (id: string, extra: Record<string, unknown> = {}) =>
  parseCompanyEntry(id, {
    kind: 'expense',
    date: '2026-12-01',
    amount: 1000,
    category: 'stock_purchase',
    ...extra,
  });

describe('purchasing', () => {
  it('prices materials per display unit and products per unit', () => {
    expect(lineAmount('material', 2500, 40_000, 'kg')).toBe(100_000);
    expect(lineAmount('material', 3, 500, 'pcs')).toBe(1500);
    expect(lineAmount('product', 24, 500, 'pcs')).toBe(12_000);
  });

  it('knows what is still to come and when an order can change', () => {
    const order = parsePurchaseOrder('o', { status: 'open', lines: [{ qty: 10, receivedQty: 0 }] });
    expect(isEditableOrder(order)).toBe(true);
    const part = parsePurchaseOrder('o', {
      status: 'partial',
      lines: [{ qty: 10, receivedQty: 4 }],
    });
    expect(isEditableOrder(part)).toBe(false);
    expect(part.lines.map(outstanding)).toEqual([6]);
  });

  it('adds the supplier terms to the received date', () => {
    expect(dueDateFor('2026-12-20', 30)).toBe('2027-01-19');
  });

  it('works out what is owed and paid per supplier from the accounts book', () => {
    const bills = supplierBills(
      [receipt('a'), receipt('b'), receipt('c', { status: 'cancelled' })],
      [
        entry('pur_a'),
        entry('pur_b'),
        entry('pay_pur_b', { kind: 'payment', refId: 'pur_b', accountId: 'boc' }),
      ],
    );
    expect(bills.map((bill) => bill.status)).toEqual(['unpaid', 'paid', 'cancelled']);
    expect(supplierTotals(bills, '2026-12-20').get('s1')).toEqual({
      owed: 1000,
      overdue: 1000,
      paid: 1000,
    });
  });

  it('checks a supplier record', () => {
    expect(supplierSchema.safeParse(toSupplierValues(null)).success).toBe(false);
    expect(supplierSchema.safeParse({ ...toSupplierValues(null), name: 'Lanka' }).success).toBe(
      true,
    );
  });
});
