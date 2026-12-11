import { describe, expect, it } from 'vitest';
import { billFromItems, colomboToday, companyPriceFor, priceListApplies, vatOn } from './billing';
import type { OrderItem } from './model';

function item(overrides: Partial<OrderItem>): OrderItem {
  return {
    productId: 'p1',
    code: 'P1',
    name: 'Product 1',
    packSize: 12,
    baseUnit: 'pcs',
    vatApplicable: true,
    qtyOrdered: 10,
    qtyAccepted: 10,
    qtySet: 10,
    unitPrice: 10_000,
    ...overrides,
  };
}

describe('price lists', () => {
  const list = { active: true, effectiveFrom: '2026-01-01' };

  it('applies an active list that has started', () => {
    expect(priceListApplies(list, '2026-01-01')).toBe(true);
    expect(priceListApplies(list, '2025-12-31')).toBe(false);
    expect(priceListApplies({ ...list, active: false }, '2026-06-01')).toBe(false);
    expect(priceListApplies(null, '2026-06-01')).toBe(false);
  });

  it('uses the override only when the list applies', () => {
    expect(companyPriceFor(10_000, list, 8_500, '2026-06-01')).toBe(8_500);
    expect(companyPriceFor(10_000, list, null, '2026-06-01')).toBe(10_000);
    expect(companyPriceFor(10_000, list, 8_500, '2025-06-01')).toBe(10_000);
    expect(companyPriceFor(10_000, null, 8_500, '2026-06-01')).toBe(10_000);
  });

  it('reads the date in Colombo time', () => {
    // 20:00 UTC on 31 Dec is already 1 Jan in Colombo (UTC+5:30).
    expect(colomboToday(new Date('2025-12-31T20:00:00Z'))).toBe('2026-01-01');
  });
});

describe('VAT', () => {
  it('rounds half up to a whole cent', () => {
    expect(vatOn(10_000, 18)).toBe(1_800);
    expect(vatOn(1_005, 18)).toBe(181); // 180.9
    expect(vatOn(25, 18)).toBe(5); // 4.5 rounds up
    expect(vatOn(0, 18)).toBe(0);
    expect(vatOn(10_000, 0)).toBe(0);
  });
});

describe('billFromItems', () => {
  it('bills the quantity set, with VAT only on VAT-applicable lines', () => {
    const built = billFromItems(
      [
        item({ productId: 'a', qtySet: 8, unitPrice: 10_000 }),
        item({ productId: 'b', qtySet: 5, unitPrice: 2_000, vatApplicable: false }),
      ],
      18,
    );
    expect(built?.totals).toEqual({
      subtotal: 90_000,
      vatableAmount: 80_000,
      vatRate: 18,
      vatAmount: 14_400,
      total: 104_400,
    });
    expect(built?.lines.map((line) => line.lineTotal)).toEqual([80_000, 10_000]);
  });

  it('leaves out lines set at zero', () => {
    const built = billFromItems(
      [item({ productId: 'a', qtySet: 0 }), item({ productId: 'b', qtySet: 3 })],
      18,
    );
    expect(built?.lines.map((line) => line.productId)).toEqual(['b']);
  });

  it('refuses a rate that is not a whole percent', () => {
    expect(billFromItems([item({})], 18.5)).toBeNull();
    expect(billFromItems([item({})], -1)).toBeNull();
  });

  it('refuses amounts that would not stay exact', () => {
    expect(
      billFromItems([item({ qtySet: 1_000_000_000, unitPrice: 1_000_000_000 })], 18),
    ).toBeNull();
  });
});
