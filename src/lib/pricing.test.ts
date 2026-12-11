import { describe, expect, it } from 'vitest';
import {
  MAX_PERCENT_BP,
  MAX_PRICE_CENTS,
  MIN_PERCENT_BP,
  applicableRows,
  applyPercentChange,
  formatBasisPoints,
  parsePercentToBasisPoints,
  previewPriceChange,
  priceIssues,
  type PriceChangeSource,
} from './pricing';

describe('parsePercentToBasisPoints', () => {
  it('reads whole and decimal percentages as basis points', () => {
    expect(parsePercentToBasisPoints('10')).toBe(1000);
    expect(parsePercentToBasisPoints('12.5')).toBe(1250);
    expect(parsePercentToBasisPoints('0.05')).toBe(5);
    expect(parsePercentToBasisPoints('+5')).toBe(500);
    expect(parsePercentToBasisPoints(' 7.25 ')).toBe(725);
  });

  it('reads decreases', () => {
    expect(parsePercentToBasisPoints('-10')).toBe(-1000);
    expect(parsePercentToBasisPoints('-0.5')).toBe(-50);
  });

  it('turns minus zero into zero', () => {
    expect(Object.is(parsePercentToBasisPoints('-0'), 0)).toBe(true);
  });

  it('rejects anything else', () => {
    for (const text of ['', 'abc', '1.234', '1,5', '--5', '5%', '.5', '5.', '12345']) {
      expect(parsePercentToBasisPoints(text)).toBeNull();
    }
  });
});

describe('formatBasisPoints', () => {
  it('writes basis points as a percentage', () => {
    expect(formatBasisPoints(1250)).toBe('12.5');
    expect(formatBasisPoints(1000)).toBe('10');
    expect(formatBasisPoints(-50)).toBe('-0.5');
    expect(formatBasisPoints(5)).toBe('0.05');
    expect(formatBasisPoints(0)).toBe('0');
  });

  it('round-trips with parsePercentToBasisPoints', () => {
    for (const bp of [0, 1, 5, 50, 100, 1250, -1250, 99_999]) {
      expect(parsePercentToBasisPoints(formatBasisPoints(bp))).toBe(bp);
    }
  });
});

describe('applyPercentChange', () => {
  it('raises and lowers a price by whole percentages', () => {
    expect(applyPercentChange(10_000, 1000)).toBe(11_000);
    expect(applyPercentChange(10_000, -1000)).toBe(9_000);
    expect(applyPercentChange(10_000, 0)).toBe(10_000);
  });

  it('rounds the new price half up to a whole cent', () => {
    // 10.05 less 10 percent is 9.045: the half cent rounds up.
    expect(applyPercentChange(1005, -1000)).toBe(905);
    // 10.05 plus 10 percent is 11.055: the half cent rounds up.
    expect(applyPercentChange(1005, 1000)).toBe(1106);
    // 0.01 plus 50 percent is 0.015, which rounds up to 0.02.
    expect(applyPercentChange(1, 5000)).toBe(2);
    // 0.01 less 50 percent is 0.005, which also rounds up to 0.01.
    expect(applyPercentChange(1, -5000)).toBe(1);
  });

  it('rounds below the half cent down', () => {
    // 1.00 plus 0.04 percent is 1.0004.
    expect(applyPercentChange(100, 4)).toBe(100);
    // 1.00 plus 0.05 percent is 1.0005, which is not yet half a cent more.
    expect(applyPercentChange(100, 5)).toBe(100);
    // 100.00 plus 0.05 percent is 100.05 exactly.
    expect(applyPercentChange(10_000, 5)).toBe(10_005);
    // 3.33 plus 15 percent is 3.8295.
    expect(applyPercentChange(333, 1500)).toBe(383);
  });

  it('never goes through floating point', () => {
    // 0.29 * 1.1 is 0.31900000000000006 as a float; exactly 0.319, so 0.32.
    expect(applyPercentChange(29, 1000)).toBe(32);
    // 1.15 * 100 is 114.99999999999999 as a float; the price stays exact.
    expect(applyPercentChange(115, 0)).toBe(115);
  });

  it('keeps zero at zero', () => {
    expect(applyPercentChange(0, 2500)).toBe(0);
    expect(applyPercentChange(0, -2500)).toBe(0);
  });

  it('handles large prices without overflow', () => {
    expect(applyPercentChange(MAX_PRICE_CENTS, MAX_PERCENT_BP)).toBe(MAX_PRICE_CENTS * 11);
    expect(applyPercentChange(MAX_PRICE_CENTS, MIN_PERCENT_BP)).toBe(MAX_PRICE_CENTS / 100);
  });

  it('rejects changes outside the allowed range', () => {
    expect(() => applyPercentChange(100, MAX_PERCENT_BP + 1)).toThrow(RangeError);
    expect(() => applyPercentChange(100, MIN_PERCENT_BP - 1)).toThrow(RangeError);
    expect(() => applyPercentChange(100, 1.5)).toThrow(RangeError);
  });
});

describe('priceIssues', () => {
  const ok = { cost: 800, companyPrice: 1000, distributorPrice: 1100, mrp: 1200 };

  it('accepts consistent prices', () => {
    expect(priceIssues(ok)).toEqual([]);
    expect(priceIssues({ cost: 0, companyPrice: 0, distributorPrice: 0, mrp: 0 })).toEqual([]);
  });

  it('allows an MRP equal to a selling price', () => {
    expect(priceIssues({ ...ok, mrp: 1100 })).toEqual([]);
  });

  it('flags an MRP below either selling price', () => {
    expect(priceIssues({ ...ok, mrp: 1099 })).toEqual([
      { field: 'mrp', key: 'products.error.mrpBelowPrice' },
    ]);
    expect(priceIssues({ ...ok, companyPrice: 1300, distributorPrice: 1000 })).toEqual([
      { field: 'mrp', key: 'products.error.mrpBelowPrice' },
    ]);
  });

  it('flags negative and oversized amounts', () => {
    expect(priceIssues({ ...ok, cost: -1 })).toEqual([
      { field: 'cost', key: 'products.error.negativePrice' },
    ]);
    expect(priceIssues({ ...ok, mrp: MAX_PRICE_CENTS + 1 })).toEqual([
      { field: 'mrp', key: 'products.error.priceTooLarge' },
    ]);
  });
});

describe('previewPriceChange', () => {
  const tea: PriceChangeSource = {
    id: 'p1',
    code: 'TEA',
    name: 'Tea',
    cost: 800,
    companyPrice: 1000,
    distributorPrice: 1100,
    mrp: 1200,
  };

  it('changes only the chosen fields', () => {
    const [row] = previewPriceChange([tea], ['companyPrice', 'distributorPrice', 'mrp'], 1000);
    expect(row?.old).toEqual({ cost: 800, companyPrice: 1000, distributorPrice: 1100, mrp: 1200 });
    expect(row?.next).toEqual({ cost: 800, companyPrice: 1100, distributorPrice: 1210, mrp: 1320 });
    expect(row?.changed).toEqual(['companyPrice', 'distributorPrice', 'mrp']);
    expect(row?.issues).toEqual([]);
  });

  it('can change the cost alone', () => {
    const [row] = previewPriceChange([tea], ['cost'], -5000);
    expect(row?.next.cost).toBe(400);
    expect(row?.changed).toEqual(['cost']);
  });

  it('marks a row whose new prices break the MRP rule', () => {
    const [row] = previewPriceChange([tea], ['companyPrice', 'distributorPrice'], 2000);
    expect(row?.next.distributorPrice).toBe(1320);
    expect(row?.issues).toEqual([{ field: 'mrp', key: 'products.error.mrpBelowPrice' }]);
    expect(applicableRows([row!])).toEqual([]);
  });

  it('reports a row with nothing to change', () => {
    const free = { ...tea, id: 'p2', cost: 0, companyPrice: 0, distributorPrice: 0, mrp: 0 };
    const [row] = previewPriceChange([free], ['companyPrice', 'mrp'], 1000);
    expect(row?.changed).toEqual([]);
    expect(applicableRows([row!])).toEqual([]);
  });

  it('keeps the order of the products', () => {
    const rows = previewPriceChange([tea, { ...tea, id: 'p3', code: 'COFFEE' }], ['mrp'], 100);
    expect(rows.map((row) => row.code)).toEqual(['TEA', 'COFFEE']);
    expect(applicableRows(rows)).toHaveLength(2);
  });
});
