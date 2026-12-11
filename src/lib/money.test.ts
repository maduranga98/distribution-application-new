import { describe, expect, it } from 'vitest';
import { add, formatLkr, multiplyQty, percentOf, toCents } from './money';

describe('toCents', () => {
  it('parses whole and decimal amounts', () => {
    expect(toCents('0')).toBe(0);
    expect(toCents('12')).toBe(1200);
    expect(toCents('12.5')).toBe(1250);
    expect(toCents('12.34')).toBe(1234);
    expect(toCents('.5')).toBe(50);
    expect(toCents('5.')).toBe(500);
  });

  it('ignores thousands separators and whitespace', () => {
    expect(toCents(' 1,234,567.89 ')).toBe(123456789);
  });

  it('handles signs', () => {
    expect(toCents('-5.5')).toBe(-550);
    expect(toCents('+5.5')).toBe(550);
  });

  it('rounds half up on the third decimal', () => {
    expect(toCents('10.004')).toBe(1000);
    expect(toCents('10.005')).toBe(1001);
    expect(toCents('10.994')).toBe(1099);
    expect(toCents('10.995')).toBe(1100);
    expect(toCents('0.999')).toBe(100);
    expect(toCents('-10.005')).toBe(-1001);
  });

  it('is exact where binary floats are not', () => {
    expect(toCents('1.15')).toBe(115);
    expect(toCents('0.07')).toBe(7);
    expect(toCents('19.99')).toBe(1999);
  });

  it('rejects invalid input', () => {
    for (const bad of ['', '.', '-', 'abc', '1.2.3', '1e5', '--1', '1 2']) {
      expect(() => toCents(bad)).toThrow(RangeError);
    }
  });
});

describe('formatLkr', () => {
  it('formats with grouping and two decimals', () => {
    expect(formatLkr(0)).toBe('Rs. 0.00');
    expect(formatLkr(5)).toBe('Rs. 0.05');
    expect(formatLkr(100)).toBe('Rs. 1.00');
    expect(formatLkr(123456)).toBe('Rs. 1,234.56');
    expect(formatLkr(100000000)).toBe('Rs. 1,000,000.00');
  });

  it('formats negatives', () => {
    expect(formatLkr(-550)).toBe('-Rs. 5.50');
  });

  it('rejects non-integer cents', () => {
    expect(() => formatLkr(10.5)).toThrow(RangeError);
  });

  it('round-trips with toCents', () => {
    expect(toCents(formatLkr(123456).replace('Rs. ', ''))).toBe(123456);
  });
});

describe('add', () => {
  it('sums cents', () => {
    expect(add()).toBe(0);
    expect(add(10, 20, 30)).toBe(60);
    expect(add(1005, -5)).toBe(1000);
  });

  it('rejects fractional cents', () => {
    expect(() => add(1, 0.5)).toThrow(RangeError);
  });
});

describe('multiplyQty', () => {
  it('multiplies by whole quantities exactly', () => {
    expect(multiplyQty(1999, 3)).toBe(5997);
    expect(multiplyQty(1999, 0)).toBe(0);
  });

  it('rounds half up on cents', () => {
    expect(multiplyQty(1999, 2.5)).toBe(4998); // 4997.5
    expect(multiplyQty(1001, 0.5)).toBe(501); // 500.5
    expect(multiplyQty(1000, 0.4)).toBe(400);
    expect(multiplyQty(1, 0.499)).toBe(0);
    expect(multiplyQty(1, 0.5)).toBe(1);
  });

  it('rounds negative amounts symmetrically', () => {
    expect(multiplyQty(-1001, 0.5)).toBe(-501);
  });

  it('rejects quantities with more than 3 decimals', () => {
    expect(() => multiplyQty(100, 1.0001)).toThrow(RangeError);
    expect(() => multiplyQty(100, Number.NaN)).toThrow(RangeError);
  });
});

describe('percentOf', () => {
  it('computes whole percentages', () => {
    expect(percentOf(10000, 10)).toBe(1000);
    expect(percentOf(10000, 0)).toBe(0);
    expect(percentOf(10000, 100)).toBe(10000);
  });

  it('rounds half up on cents', () => {
    expect(percentOf(1005, 10)).toBe(101); // 100.5
    expect(percentOf(1004, 10)).toBe(100); // 100.4
    expect(percentOf(1006, 10)).toBe(101); // 100.6
    expect(percentOf(5, 10)).toBe(1); // 0.5
    expect(percentOf(4, 10)).toBe(0); // 0.4
  });

  it('supports fractional percentages', () => {
    expect(percentOf(10000, 7.5)).toBe(750);
    expect(percentOf(999, 12.25)).toBe(122); // 122.3775
    expect(percentOf(1000, 0.05)).toBe(1); // 0.5
  });

  it('rounds negative amounts symmetrically', () => {
    expect(percentOf(-1005, 10)).toBe(-101);
  });

  it('rejects percentages with more than 2 decimals', () => {
    expect(() => percentOf(100, 1.005)).toThrow(RangeError);
  });
});
