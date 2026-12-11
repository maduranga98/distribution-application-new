import { describe, expect, it } from 'vitest';
import { colomboToday, companyPriceFor, priceListApplies } from './billing';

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
