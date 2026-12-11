import { describe, expect, it } from 'vitest';
import { audiencesFor, newOrderEmail } from './notify';
import { currentQty, orderValue, readItems } from './model';

const line = {
  productId: 'p1',
  code: 'P1',
  name: 'Tea',
  packSize: 12,
  baseUnit: 'pcs',
  vatApplicable: true,
  qtyOrdered: 24,
  qtyAccepted: null,
  qtySet: null,
  unitPrice: 15_000,
};

describe('readItems', () => {
  it('reads well-formed lines', () => {
    expect(readItems([line])).toEqual([line]);
  });

  it('rejects an empty list, a repeated product and bad numbers', () => {
    expect(readItems([])).toBeNull();
    expect(readItems('x')).toBeNull();
    expect(readItems([line, line])).toBeNull();
    expect(readItems([{ ...line, qtyOrdered: 0 }])).toBeNull();
    expect(readItems([{ ...line, qtyOrdered: 1.5 }])).toBeNull();
    expect(readItems([{ ...line, unitPrice: -1 }])).toBeNull();
    expect(readItems([{ ...line, qtySet: -2 }])).toBeNull();
  });

  it('rejects too many lines', () => {
    const many = Array.from({ length: 51 }, (_, index) => ({ ...line, productId: `p${index}` }));
    expect(readItems(many)).toBeNull();
  });
});

describe('order value', () => {
  it('uses the latest quantity of each line', () => {
    expect(currentQty({ ...line, qtyAccepted: 20 })).toBe(20);
    expect(currentQty({ ...line, qtyAccepted: 20, qtySet: 18 })).toBe(18);
    expect(orderValue([line, { ...line, productId: 'p2', qtyAccepted: 10 }])).toBe(
      24 * 15_000 + 10 * 15_000,
    );
  });

  it('returns null when the value would not stay exact', () => {
    expect(
      orderValue([{ ...line, qtyOrdered: 1_000_000_000, unitPrice: 1_000_000_000 }]),
    ).toBeNull();
  });
});

describe('notification audiences', () => {
  it('tells the company about new and finished work', () => {
    expect(audiencesFor('placed', false)).toEqual(['company']);
    expect(audiencesFor('set', false)).toEqual(['company']);
    expect(audiencesFor('grn_approved', false)).toEqual(['company']);
  });

  it('tells the store when there is something to pick', () => {
    expect(audiencesFor('sent_to_store', false)).toEqual(['store']);
  });

  it('tells the distributor about progress on its order', () => {
    for (const status of ['accepted', 'billed', 'dispatched', 'rejected'] as const) {
      expect(audiencesFor(status, false)).toEqual(['distributor']);
    }
  });

  it('tells the other side when an order is withdrawn', () => {
    expect(audiencesFor('cancelled', true)).toEqual(['company']);
    expect(audiencesFor('cancelled', false)).toEqual(['distributor']);
  });

  it('words the owner email', () => {
    const email = newOrderEmail(
      {
        id: 'o1',
        orderNo: 'ORD-000123',
        distributorId: 'd1',
        distributorName: 'Kandy Traders',
        lineCount: 4,
      },
      'Acme',
    );
    expect(email.subject).toBe('New order ORD-000123 from Kandy Traders');
    expect(email.text).toContain('Lines: 4');
  });
});
